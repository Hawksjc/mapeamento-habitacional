#!/usr/bin/env python3
"""Servidor local de arquivos estáticos (somente biblioteca padrão). Uso: python serve.py [porta]"""
import gzip, http.server, os, socketserver, sys, webbrowser
from functools import partial

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public")
PORTA = int(sys.argv[1]) if len(sys.argv) > 1 else 8080


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".json": "application/json", ".mjs": "text/javascript"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_GET(self):
        path = self.translate_path(self.path.split("?")[0])
        if path.endswith(".json") and os.path.isfile(path) and "gzip" in self.headers.get("Accept-Encoding", ""):
            with open(path, "rb") as f:
                dados = gzip.compress(f.read(), 6)
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Content-Length", str(len(dados)))
            self.end_headers()
            self.wfile.write(dados)
            return
        super().do_GET()


class Servidor(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == "__main__":
    with Servidor(("127.0.0.1", PORTA), partial(Handler, directory=RAIZ)) as srv:
        url = f"http://localhost:{PORTA}"
        print(f"Inteligência Habitacional — DPH rodando em {url}  (Ctrl+C para encerrar)")
        if "--sem-navegador" not in sys.argv:
            webbrowser.open(url)
        try:
            srv.serve_forever()
        except KeyboardInterrupt:
            print("\nEncerrado.")
