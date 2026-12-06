export type ExportEnv = {
  /** Share the file through the share sheet. Resolves false when file sharing is unavailable. */
  share: ((file: File) => Promise<boolean>) | undefined;
  createUrl: (blob: Blob) => string;
  revokeUrl: (url: string) => void;
  /** Attach a download link to the DOM, click it, then remove it. */
  attachAndClick: (url: string, filename: string) => void;
  later: (fn: () => void) => void;
};

export type ExportResult = "shared" | "downloaded" | "cancelled" | "failed";

/** Share the backup as a file where possible, else download it. Only "shared" and "downloaded" mean it started. */
export async function exportBackupFile(json: string, filename: string, env: ExportEnv): Promise<ExportResult> {
  try {
    if (env.share) {
      const file = new File([json], filename, { type: "application/json" });
      try {
        if (await env.share(file)) return "shared";
      } catch (e) {
        if ((e as { name?: string })?.name === "AbortError") return "cancelled";
      }
    }
    const url = env.createUrl(new Blob([json], { type: "application/json" }));
    env.attachAndClick(url, filename);
    env.later(() => env.revokeUrl(url));
    return "downloaded";
  } catch {
    return "failed";
  }
}

export function browserExportEnv(): ExportEnv {
  return {
    share: async (file) => {
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (!nav.share || !nav.canShare?.({ files: [file] })) return false;
      await nav.share({ files: [file], title: "Myoquant backup" });
      return true;
    },
    createUrl: (blob) => URL.createObjectURL(blob),
    revokeUrl: (url) => URL.revokeObjectURL(url),
    attachAndClick: (url, filename) => {
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      a.remove();
    },
    later: (fn) => void setTimeout(fn, 30_000),
  };
}
