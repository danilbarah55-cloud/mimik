export const FIXED_PYTHON_SCRIPT = `import socket
import struct
import threading
import tkinter as tk
from tkinter import messagebox, ttk


def relay(a: socket.socket, b: socket.socket) -> None:
    try:
        while True:
            buf = a.recv(65536)
            if not buf:
                break
            b.sendall(buf)
    except OSError:
        pass
    finally:
        for s in (a, b):
            try:
                s.close()
            except OSError:
                pass


def recv_exact(sock: socket.socket, n: int) -> bytes:
    data = bytearray()
    while len(data) < n:
        chunk = sock.recv(n - len(data))
        if not chunk:
            raise EOFError("EOF")
        data.extend(chunk)
    return bytes(data)


def read_varint(buf: bytes, offset: int) -> tuple[int, int]:
    num_read = 0
    result = 0
    while offset + num_read < len(buf):
        b = buf[offset + num_read]
        result |= (b & 0x7F) << (7 * num_read)
        num_read += 1
        if num_read > 5:
            raise ValueError("VarInt too big")
        if (b & 0x80) == 0:
            return result, offset + num_read
    raise EOFError("Incomplete VarInt")


def write_varint(value: int) -> bytes:
    out = bytearray()
    v = value & 0xFFFFFFFF
    while True:
        temp = v & 0x7F
        v >>= 7
        if v != 0:
            temp |= 0x80
        out.append(temp)
        if v == 0:
            break
    return bytes(out)


def rewrite_mc_handshake(first_chunk: bytes, target_host: str, target_port: int) -> bytes:
    """Rewrites Minecraft Handshake (0x00) serverAddress so Velocity/ReallyWorld accepts 0.0.0.0/127.0.0.1."""
    try:
        pkt_len, off = read_varint(first_chunk, 0)
        if len(first_chunk) < off + pkt_len:
            return first_chunk
        pkt_id, off2 = read_varint(first_chunk, off)
        if pkt_id != 0:
            return first_chunk
        proto_ver, off3 = read_varint(first_chunk, off2)
        host_len, off4 = read_varint(first_chunk, off3)
        off5 = off4 + host_len + 2  # skip original host + uint16 port
        if off5 > off + pkt_len:
            return first_chunk
        next_state, _ = read_varint(first_chunk, off5)

        host_b = target_host.encode("utf-8")
        body = (
            write_varint(0)
            + write_varint(proto_ver)
            + write_varint(len(host_b))
            + host_b
            + struct.pack("!H", target_port)
            + write_varint(next_state)
        )
        rebuilt = write_varint(len(body)) + body
        return rebuilt + first_chunk[off + pkt_len :]
    except Exception:
        return first_chunk


def socks5_connect(
    up_host: str, up_port: int, target_host: str, target_port: int
) -> socket.socket:
    up = socket.create_connection((up_host, up_port), timeout=8.0)
    up.settimeout(None)
    up.sendall(b"\\x05\\x01\\x00")
    resp = recv_exact(up, 2)
    if resp[0] != 5 or resp[1] != 0:
        up.close()
        raise RuntimeError("SOCKS5 handshake failed")

    host_b = target_host.encode("utf-8")
    req = bytearray(b"\\x05\\x01\\x00\\x03")
    req.append(len(host_b))
    req.extend(host_b)
    req.extend(struct.pack("!H", target_port))
    up.sendall(bytes(req))

    hdr = recv_exact(up, 4)
    if hdr[0] != 5 or hdr[1] != 0:
        up.close()
        raise RuntimeError(f"SOCKS5 connect status {hdr[1]}")

    atyp = hdr[3]
    if atyp == 1:
        recv_exact(up, 6)
    elif atyp == 3:
        ln = recv_exact(up, 1)[0]
        recv_exact(up, ln + 2)
    elif atyp == 4:
        recv_exact(up, 18)
    else:
        up.close()
        raise RuntimeError("Unsupported ATYP")

    return up


class ProxyNode:
    def __init__(
        self,
        listen_port: int,
        mode: str,
        target: tuple[str, int] | None,
        upstream: tuple[str, int] | None,
        log_fn,
    ):
        self.listen_port = listen_port
        self.mode = mode  # "mc-bridge" or "socks5"
        self.target = target
        self.upstream = upstream
        self.log = log_fn
        self._stop = threading.Event()
        self._srv: socket.socket | None = None

    def start(self) -> None:
        self._stop.clear()
        threading.Thread(target=self._run, daemon=True).start()

    def stop(self) -> None:
        self._stop.set()
        if self._srv:
            try:
                self._srv.close()
            except OSError:
                pass

    def _handle_mc_bridge(self, client: socket.socket) -> None:
        if not self.target:
            client.close()
            return
        t_host, t_port = self.target
        try:
            client.settimeout(8.0)
            first = client.recv(65536)
            if not first:
                client.close()
                return
            client.settimeout(None)

            if self.upstream is None:
                remote = socket.create_connection((t_host, t_port), timeout=8.0)
                remote.settimeout(None)
            else:
                remote = socks5_connect(self.upstream[0], self.upstream[1], t_host, t_port)

            patched = rewrite_mc_handshake(first, t_host, t_port)
            remote.sendall(patched)
            threading.Thread(target=relay, args=(client, remote), daemon=True).start()
            threading.Thread(target=relay, args=(remote, client), daemon=True).start()
        except Exception as exc:
            self.log(f"[Port {self.listen_port}] {exc}")
            try:
                client.close()
            except OSError:
                pass

    def _handle_socks5(self, client: socket.socket) -> None:
        try:
            client.settimeout(8.0)
            hdr = recv_exact(client, 2)
            if hdr[0] != 5:
                client.close()
                return
            recv_exact(client, hdr[1])
            client.sendall(b"\\x05\\x00")

            req = recv_exact(client, 4)
            ver, cmd, _, atyp = req
            if ver != 5 or cmd != 1:
                client.sendall(b"\\x05\\x07\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00")
                client.close()
                return

            if atyp == 1:
                host = socket.inet_ntoa(recv_exact(client, 4))
            elif atyp == 3:
                ln = recv_exact(client, 1)[0]
                host = recv_exact(client, ln).decode("utf-8")
            elif atyp == 4:
                host = socket.inet_ntop(socket.AF_INET6, recv_exact(client, 16))
            else:
                client.sendall(b"\\x05\\x08\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00")
                client.close()
                return

            port = struct.unpack("!H", recv_exact(client, 2))[0]
            client.settimeout(None)

            if self.upstream is None:
                remote = socket.create_connection((host, port), timeout=8.0)
                remote.settimeout(None)
            else:
                remote = socks5_connect(self.upstream[0], self.upstream[1], host, port)

            client.sendall(b"\\x05\\x00\\x00\\x01\\x00\\x00\\x00\\x00\\x00\\x00")
            threading.Thread(target=relay, args=(client, remote), daemon=True).start()
            threading.Thread(target=relay, args=(remote, client), daemon=True).start()
        except Exception as exc:
            self.log(f"[Port {self.listen_port}] {exc}")
            try:
                client.close()
            except OSError:
                pass

    def _run(self) -> None:
        bind_host = "0.0.0.0" if self.mode == "mc-bridge" else "127.0.0.1"
        srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        srv.settimeout(1.0)
        try:
            srv.bind((bind_host, self.listen_port))
            srv.listen(64)
        except OSError as exc:
            self.log(f"[!] Не удалось открыть {bind_host}:{self.listen_port}: {exc}")
            return

        self._srv = srv
        up_label = "DIRECT" if not self.upstream else f"SOCKS5 {self.upstream[0]}:{self.upstream[1]}"
        if self.mode == "mc-bridge" and self.target:
            self.log(
                f"[+] MC-мост {bind_host}:{self.listen_port} -> {self.target[0]}:{self.target[1]} ({up_label})"
            )
        else:
            self.log(f"[+] SOCKS5 {bind_host}:{self.listen_port} ({up_label})")

        while not self._stop.is_set():
            try:
                conn, _ = srv.accept()
                handler = self._handle_mc_bridge if self.mode == "mc-bridge" else self._handle_socks5
                threading.Thread(target=handler, args=(conn,), daemon=True).start()
            except (socket.timeout, TimeoutError):
                continue
            except OSError:
                break

        try:
            srv.close()
        except OSError:
            pass
        self.log(f"[-] Остановлен {bind_host}:{self.listen_port}")


class DualClientApp:
    def __init__(self, root: tk.Tk):
        self.root = root
        self.root.title("DualLink 1.21.11 — MC Bridge (0.0.0.0:25565) & Focus Switcher")
        self.root.geometry("700x600")
        self.root.configure(bg="#111318")
        self.root.resizable(False, False)

        self.active_client = tk.StringVar(value="CLIENT A")
        self.nodes: list[ProxyNode] = []

        self._setup_style()
        self._build_ui()
        self._bind_hotkeys()
        self.root.protocol("WM_DELETE_WINDOW", self._on_close)

    def _setup_style(self) -> None:
        style = ttk.Style(self.root)
        style.theme_use("clam")
        style.configure("TFrame", background="#111318")
        style.configure("Card.TFrame", background="#191d26")
        style.configure("TLabel", background="#111318", foreground="#e6edf3", font=("Segoe UI", 10))
        style.configure("Card.TLabel", background="#191d26", foreground="#e6edf3", font=("Segoe UI", 10))
        style.configure("Title.TLabel", background="#111318", foreground="#f0f6fc", font=("Segoe UI", 15, "bold"))
        style.configure("Sub.TLabel", background="#111318", foreground="#8b949e", font=("Segoe UI", 9))
        style.configure(
            "Accent.TButton", background="#238636", foreground="#ffffff", font=("Segoe UI", 10, "bold"), padding=8
        )
        style.map("Accent.TButton", background=[("active", "#2ea043")])
        style.configure(
            "Danger.TButton", background="#da3633", foreground="#ffffff", font=("Segoe UI", 10, "bold"), padding=8
        )
        style.map("Danger.TButton", background=[("active", "#f85149")])
        style.configure(
            "Switch.TButton", background="#1f6feb", foreground="#ffffff", font=("Segoe UI", 10, "bold"), padding=8
        )
        style.map("Switch.TButton", background=[("active", "#388bfd")])

    def _copy_addr(self, addr: str) -> None:
        self.root.clipboard_clear()
        self.root.clipboard_append(addr)
        self._log(f"[*] Скопирован адрес: {addr}")

    def _build_ui(self) -> None:
        pad = {"padx": 16, "pady": 8}

        top = ttk.Frame(self.root)
        top.pack(fill="x", **pad)
        ttk.Label(top, text="DUALLINK // MC 1.21.11", style="Title.TLabel").pack(anchor="w")
        ttk.Label(
            top,
            text="Локальные адреса 0.0.0.0:25565 / 25566 (как в Xameleon) и быстрое переключение фокуса",
            style="Sub.TLabel",
        ).pack(anchor="w")

        ctrl_card = ttk.Frame(self.root, style="Card.TFrame", padding=12)
        ctrl_card.pack(fill="x", padx=16, pady=6)

        row_ctrl = ttk.Frame(ctrl_card, style="Card.TFrame")
        row_ctrl.pack(fill="x")

        ttk.Label(row_ctrl, text="Активное управление:", style="Card.TLabel").pack(side="left")
        self.lbl_active = tk.Label(
            row_ctrl,
            textvariable=self.active_client,
            bg="#1f6feb",
            fg="#ffffff",
            font=("Segoe UI", 10, "bold"),
            padx=12,
            pady=4,
        )
        self.lbl_active.pack(side="left", padx=10)

        ttk.Button(row_ctrl, text="Переключить (F8)", style="Switch.TButton", command=self.toggle_client).pack(
            side="right"
        )

        prof_card = ttk.Frame(self.root, style="Card.TFrame", padding=12)
        prof_card.pack(fill="x", padx=16, pady=6)
        prof_card.columnconfigure(1, weight=1)

        # Profile A
        ttk.Label(prof_card, text="Профиль A — 0.0.0.0:25565 (для 1-го окна Minecraft)", style="Card.TLabel").grid(
            row=0, column=0, sticky="w", pady=(0, 4)
        )
        btns_a = ttk.Frame(prof_card, style="Card.TFrame")
        btns_a.grid(row=0, column=1, sticky="e", pady=(0, 4))
        ttk.Button(btns_a, text="Копировать 0.0.0.0:25565", command=lambda: self._copy_addr("0.0.0.0:25565")).pack(
            side="left", padx=(0, 4)
        )
        ttk.Button(btns_a, text="127.0.0.1:25565", command=lambda: self._copy_addr("127.0.0.1:25565")).pack(
            side="left"
        )

        ttk.Label(prof_card, text="Целевой сервер (host:port):", style="Card.TLabel").grid(row=1, column=0, sticky="w")
        self.a_target = ttk.Entry(prof_card, width=30)
        self.a_target.insert(0, "mc.reallyworld.ru:25565")
        self.a_target.grid(row=1, column=1, sticky="e", pady=2)

        self.a_use_proxy = tk.BooleanVar(value=False)
        ttk.Checkbutton(prof_card, text="Через SOCKS5 апстрим", variable=self.a_use_proxy).grid(
            row=2, column=0, sticky="w"
        )
        self.a_upstream = ttk.Entry(prof_card, width=30)
        self.a_upstream.insert(0, "127.0.0.1:9050")
        self.a_upstream.grid(row=2, column=1, sticky="e", pady=2)

        ttk.Separator(prof_card, orient="horizontal").grid(row=3, column=0, columnspan=2, sticky="ew", pady=10)

        # Profile B
        ttk.Label(prof_card, text="Профиль B — 0.0.0.0:25566 (для 2-го окна Minecraft)", style="Card.TLabel").grid(
            row=4, column=0, sticky="w", pady=(0, 4)
        )
        btns_b = ttk.Frame(prof_card, style="Card.TFrame")
        btns_b.grid(row=4, column=1, sticky="e", pady=(0, 4))
        ttk.Button(btns_b, text="Копировать 0.0.0.0:25566", command=lambda: self._copy_addr("0.0.0.0:25566")).pack(
            side="left", padx=(0, 4)
        )
        ttk.Button(btns_b, text="127.0.0.1:25566", command=lambda: self._copy_addr("127.0.0.1:25566")).pack(
            side="left"
        )

        ttk.Label(prof_card, text="Целевой сервер (host:port):", style="Card.TLabel").grid(row=5, column=0, sticky="w")
        self.b_target = ttk.Entry(prof_card, width=30)
        self.b_target.insert(0, "mc.reallyworld.ru:25565")
        self.b_target.grid(row=5, column=1, sticky="e", pady=2)

        self.b_use_proxy = tk.BooleanVar(value=False)
        ttk.Checkbutton(prof_card, text="Через SOCKS5 апстрим", variable=self.b_use_proxy).grid(
            row=6, column=0, sticky="w"
        )
        self.b_upstream = ttk.Entry(prof_card, width=30)
        self.b_upstream.insert(0, "127.0.0.1:9050")
        self.b_upstream.grid(row=6, column=1, sticky="e", pady=2)

        btns = ttk.Frame(self.root)
        btns.pack(fill="x", padx=16, pady=6)
        ttk.Button(btns, text="Запустить узлы", style="Accent.TButton", command=self.start_nodes).pack(
            side="left", expand=True, fill="x", padx=(0, 6)
        )
        ttk.Button(btns, text="Остановить", style="Danger.TButton", command=self.stop_nodes).pack(
            side="left", expand=True, fill="x", padx=(6, 0)
        )

        self.log_box = tk.Text(
            self.root,
            height=9,
            bg="#0d1117",
            fg="#c9d1d9",
            insertbackground="#c9d1d9",
            relief="flat",
            font=("Consolas", 9),
            state="disabled",
        )
        self.log_box.pack(fill="both", expand=True, padx=16, pady=(4, 14))

    def _bind_hotkeys(self) -> None:
        self.root.bind("<F8>", lambda _e: self.toggle_client())
        try:
            import keyboard  # type: ignore

            keyboard.add_hotkey("f8", lambda: self.root.after(0, self.toggle_client))
            self._log("[*] Глобальный хоткей F8 активен (через библиотеку keyboard)")
        except Exception:
            self._log("[*] F8 работает в фокусе окна (для глобального перехвата: pip install keyboard)")

    def toggle_client(self) -> None:
        nxt = "CLIENT B" if self.active_client.get() == "CLIENT A" else "CLIENT A"
        self.active_client.set(nxt)
        color = "#1f6feb" if nxt == "CLIENT A" else "#8957e5"
        self.lbl_active.configure(bg=color)
        self._log(f"[>] Управление переключено на {nxt}")

    @staticmethod
    def _parse_host_port(raw: str, default_port: int | None = None) -> tuple[str, int]:
        cleaned = raw.strip()
        if ":" in cleaned:
            host, port_s = cleaned.rsplit(":", 1)
            port = int(port_s.strip())
        elif default_port is not None:
            host, port = cleaned, default_port
        else:
            raise ValueError("Missing port")
        if not host.strip() or not (1 <= port <= 65535):
            raise ValueError("Invalid host or port")
        return host.strip(), port

    def start_nodes(self) -> None:
        self.stop_nodes()
        try:
            tgt_a = self._parse_host_port(self.a_target.get(), 25565)
            tgt_b = self._parse_host_port(self.b_target.get(), 25565)
            up_a = self._parse_host_port(self.a_upstream.get()) if self.a_use_proxy.get() else None
            up_b = self._parse_host_port(self.b_upstream.get()) if self.b_use_proxy.get() else None
        except ValueError:
            messagebox.showerror("Ошибка адреса", "Укажите сервер/прокси в формате host:port")
            return

        node_a = ProxyNode(25565, "mc-bridge", tgt_a, up_a, self._log)
        node_b = ProxyNode(25566, "mc-bridge", tgt_b, up_b, self._log)
        node_a.start()
        node_b.start()
        self.nodes = [node_a, node_b]

    def stop_nodes(self) -> None:
        for n in self.nodes:
            n.stop()
        self.nodes.clear()

    def _log(self, msg: str) -> None:
        def append() -> None:
            self.log_box.configure(state="normal")
            self.log_box.insert("end", msg + "\\n")
            self.log_box.see("end")
            self.log_box.configure(state="disabled")

        self.root.after(0, append)

    def _on_close(self) -> None:
        self.stop_nodes()
        self.root.destroy()


if __name__ == "__main__":
    root = tk.Tk()
    app = DualClientApp(root)
    root.mainloop()
`;

export interface ScriptRepairItem {
  id: string;
  original: string;
  fixed: string;
  descriptionRu: string;
  descriptionEn: string;
}

export const SCRIPT_REPAIRS: ScriptRepairItem[] = [
  {
    id: 'mc-bridge-mode',
    original: 'Только SOCKS5 10801/10802',
    fixed: 'MC-мост 0.0.0.0:25565 / 25566 + кнопка Копировать',
    descriptionRu: 'Добавлен режим локального адреса 0.0.0.0:25565 / 25566 с перезаписью Handshake под mc.reallyworld.ru.',
    descriptionEn: 'Added local 0.0.0.0:25565 / 25566 bridge with Minecraft Handshake host rewrite and one-click Copy.',
  },
  {
    id: 'init-dunder',
    original: 'def init(self, ...)',
    fixed: 'def __init__(self, ...)',
    descriptionRu: 'Исправлены конструкторы классов ProxyNode и DualClientApp (двойное подчёркивание __init__).',
    descriptionEn: 'Fixed class constructors in ProxyNode and DualClientApp (double-underscore __init__).',
  },
  {
    id: 'main-guard',
    original: 'if name == "main":',
    fixed: 'if __name__ == "__main__":',
    descriptionRu: 'Восстановлена точка входа Python __name__ == "__main__".',
    descriptionEn: 'Restored Python entry point guard __name__ == "__main__".',
  },
  {
    id: 'indentation',
    original: 'while not self._stop.is_set(): (вне _run)',
    fixed: 'Вложен в ProxyNode._run с отступами 4 пробела',
    descriptionRu: 'Восстановлены отступы всех функций, классов и цикла accept() внутри ProxyNode._run.',
    descriptionEn: 'Restored 4-space indentation across all functions, classes, and the accept() loop inside ProxyNode._run.',
  },
  {
    id: 'graceful-close',
    original: 'Таймаут и закрытие окна без stop_nodes()',
    fixed: 'WM_DELETE_WINDOW -> stop_nodes() + DIRECT по умолчанию',
    descriptionRu: 'Профиль B переведён в DIRECT по умолчанию, добавлено корректное освобождение портов при закрытии.',
    descriptionEn: 'Profile B defaults to DIRECT mode with clean socket shutdown on window close.',
  },
];
