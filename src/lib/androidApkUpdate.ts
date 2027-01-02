import { registerPlugin } from "@capacitor/core";
import type { InstalledAndroidApp } from "./androidRelease";

export interface VerifiedAndroidReleaseRequest {
  version: string;
  packageId: string;
  downloadUrl: string;
  sha256: string;
}

export interface AndroidApkUpdatePlugin {
  getInstalledAppInfo(): Promise<InstalledAndroidApp>;
  downloadAndVerifyRelease(request: VerifiedAndroidReleaseRequest): Promise<{ version: string }>;
  installVerifiedApk(): Promise<{ status: "installer-opened" | "cancelled" }>;
  openInstallPermissionSettings(): Promise<{ granted: boolean }>;
  cancelDownload(): Promise<{ cancelled: boolean }>;
  discardVerifiedApk(): Promise<void>;
}

export const AndroidApkUpdate = registerPlugin<AndroidApkUpdatePlugin>("AndroidApkUpdate");
