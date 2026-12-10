#!/usr/bin/env python3
"""Minimal zero-dependency PTY wrapper controlled via NDJSON on stdin."""

import argparse
import base64
import errno
import fcntl
import json
import os
import pty
import select
import signal
import struct
import sys
import termios
import time


def clamp_winsize(cols, rows):
    c = max(20, min(500, int(cols)))
    r = max(5, min(200, int(rows)))
    return c, r


def set_winsize(fd, cols, rows):
    c, r = clamp_winsize(cols, rows)
    try:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", r, c, 0, 0))
    except OSError:
        pass


def signal_process_group(pid, sig):
    if pid <= 0:
        return
    try:
        os.killpg(pid, sig)
    except ProcessLookupError:
        return
    except OSError:
        try:
            os.kill(pid, sig)
        except OSError:
            pass


def wait_status_to_exitcode(status):
    if hasattr(os, "waitstatus_to_exitcode"):
        return os.waitstatus_to_exitcode(status)
    if os.WIFEXITED(status):
        return os.WEXITSTATUS(status)
    if os.WIFSIGNALED(status):
        return 128 + os.WTERMSIG(status)
    return 1


def write_all_master(master_fd, data):
    view = memoryview(data)
    offset = 0
    while offset < len(view):
        try:
            written = os.write(master_fd, view[offset:])
            if written <= 0:
                break
            offset += written
        except OSError as err:
            if err.errno in (errno.EAGAIN, errno.EWOULDBLOCK, errno.EINTR):
                select.select([], [master_fd], [], 0.1)
                continue
            return False
    return True


def parse_args(argv):
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--cwd", default=os.path.expanduser("~"))
    parser.add_argument("--cols", type=int, default=120)
    parser.add_argument("--rows", type=int, default=36)
    parser.add_argument("command", nargs=argparse.REMAINDER)
    ns = parser.parse_args(argv)
    cmd = list(ns.command)
    if cmd and cmd[0] == "--":
        cmd = cmd[1:]
    if not cmd:
        cmd = [os.environ.get("SHELL") or "/bin/zsh"]
    cols, rows = clamp_winsize(ns.cols, ns.rows)
    return ns.cwd, cols, rows, cmd


def handle_control_line(line_bytes, master_fd, child_pid, master_write_buf):
    if not line_bytes:
        return
    try:
        msg = json.loads(line_bytes.decode("utf-8", errors="replace"))
    except Exception:
        return
    if not isinstance(msg, dict):
        return
    kind = msg.get("t")
    if kind == "i":
        raw_b64 = msg.get("d")
        if isinstance(raw_b64, str) and raw_b64:
            try:
                raw = base64.b64decode(raw_b64)
            except Exception:
                return
            if raw:
                if len(master_write_buf) + len(raw) <= 4 * 1024 * 1024:
                    master_write_buf.extend(raw)
    elif kind == "r":
        cols = msg.get("c", 120)
        rows = msg.get("r", 36)
        try:
            set_winsize(master_fd, cols, rows)
            signal_process_group(child_pid, signal.SIGWINCH)
        except Exception:
            pass
    elif kind == "k":
        sig_name = str(msg.get("s", "SIGTERM")).upper()
        sig_map = {
            "SIGHUP": signal.SIGHUP,
            "SIGTERM": signal.SIGTERM,
            "SIGKILL": signal.SIGKILL,
            "SIGINT": signal.SIGINT,
        }
        sig = sig_map.get(sig_name, signal.SIGTERM)
        signal_process_group(child_pid, sig)


def main():
    cwd, cols, rows, cmd = parse_args(sys.argv[1:])
    pid, master_fd = pty.fork()

    if pid == 0:
        try:
            set_winsize(0, cols, rows)
        except Exception:
            pass
        if cwd and os.path.isdir(cwd):
            try:
                os.chdir(cwd)
            except OSError:
                pass
        try:
            os.execvp(cmd[0], cmd)
        except Exception as err:
            sys.stderr.write(f"pty-helper exec failed ({cmd[0]}): {err}\n")
            sys.stderr.flush()
            os._exit(127)

    set_winsize(master_fd, cols, rows)
    try:
        os.set_blocking(master_fd, False)
    except OSError:
        pass

    stdin_fd = sys.stdin.fileno()
    try:
        os.set_blocking(stdin_fd, False)
    except OSError:
        pass

    stdin_open = True
    stdin_buf = bytearray()
    master_write_buf = bytearray()
    master_open = True
    stdout_buf = sys.stdout.buffer

    def terminate_child_on_eof():
        signal_process_group(pid, signal.SIGHUP)
        signal_process_group(pid, signal.SIGTERM)
        deadline = time.monotonic() + 0.35
        while time.monotonic() < deadline:
            try:
                waited_pid, _ = os.waitpid(pid, os.WNOHANG)
                if waited_pid == pid:
                    return
            except ChildProcessError:
                return
            time.sleep(0.03)
        signal_process_group(pid, signal.SIGKILL)

    def forward_signal(signum, _frame):
        signal_process_group(pid, signum)

    for sig in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
        try:
            signal.signal(sig, forward_signal)
        except Exception:
            pass

    while master_open:
        watch_read = [master_fd]
        if stdin_open:
            watch_read.append(stdin_fd)
        watch_write = [master_fd] if master_write_buf else []
        try:
            readable, writable, _ = select.select(watch_read, watch_write, [], 0.25)
        except InterruptedError:
            continue
        except OSError:
            break

        if stdin_open and stdin_fd in readable:
            while True:
                try:
                    chunk = os.read(stdin_fd, 65536)
                except OSError as err:
                    if err.errno in (errno.EAGAIN, errno.EWOULDBLOCK):
                        break
                    if err.errno == errno.EINTR:
                        continue
                    chunk = b""
                if not chunk:
                    stdin_open = False
                    terminate_child_on_eof()
                    break
                stdin_buf.extend(chunk)
                while True:
                    nl = stdin_buf.find(b"\n")
                    if nl < 0:
                        break
                    line = bytes(stdin_buf[:nl]).strip()
                    del stdin_buf[: nl + 1]
                    if line:
                        handle_control_line(line, master_fd, pid, master_write_buf)

        if master_open and master_write_buf and master_fd in writable:
            try:
                written = os.write(master_fd, memoryview(master_write_buf)[:16384])
                if written > 0:
                    del master_write_buf[:written]
            except OSError as err:
                if err.errno not in (errno.EAGAIN, errno.EWOULDBLOCK, errno.EINTR):
                    master_open = False

        if master_fd in readable:
            while True:
                try:
                    out = os.read(master_fd, 16384)
                except OSError as err:
                    if err.errno in (errno.EAGAIN, errno.EWOULDBLOCK):
                        break
                    if err.errno == errno.EINTR:
                        continue
                    master_open = False
                    break
                if not out:
                    master_open = False
                    break
                try:
                    stdout_buf.write(out)
                    stdout_buf.flush()
                except BrokenPipeError:
                    master_open = False
                    signal_process_group(pid, signal.SIGTERM)
                    break

    try:
        os.close(master_fd)
    except OSError:
        pass

    exit_code = 0
    try:
        _, status = os.waitpid(pid, 0)
        exit_code = wait_status_to_exitcode(status)
    except ChildProcessError:
        exit_code = 0
    except OSError:
        exit_code = 1

    sys.exit(exit_code)


if __name__ == "__main__":
    main()
