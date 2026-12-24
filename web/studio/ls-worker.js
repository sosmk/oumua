// Language-service worker: runs the real OUMUA parser/checker (served from /lib) off the UI thread.
import { LanguageService } from "/lib/lsp/service.js";

let svc = new LanguageService({}, "src/main.oum");
self.onmessage = (e) => {
  const { id, method, params } = e.data;
  try {
    let result;
    switch (method) {
      case "load": svc = new LanguageService(params.files, params.entry); result = true; break;
      case "setFile": svc.setFile(params.path, params.content); result = true; break;
      case "deleteFile": svc.deleteFile(params.path); result = true; break;
      case "diagnostics": case "hover": case "definition": case "references": case "rename":
      case "completions": case "signatureHelp": case "symbols": case "format":
        result = svc[method](...(params.args ?? []));
        break;
      default: throw new Error(`unknown method ${method}`);
    }
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.stack || err) });
  }
};
self.postMessage({ ready: true });
