"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export type DeviceItem = {
  id: string;
  platformDeviceId: string;
  label: string;
  status: "verified" | "pending_verification" | "revoked";
  verificationMethod: string | null;
  verifiedAt: string | null;
  createdAt: string;
  isCurrentDevice: boolean;
};

export function DeviceManager({ initialDevices, currentDeviceId }: { initialDevices: DeviceItem[]; currentDeviceId: string | null }) {
  const router = useRouter();
  const [devices, setDevices] = useState<DeviceItem[]>(initialDevices);
  const [currentId, setCurrentId] = useState<string | null>(currentDeviceId);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const hasVerifiedDevice = devices.some((d) => d.status === "verified");
  const currentDevice = devices.find((d) => d.id === currentId) ?? null;

  async function refreshList() {
    const res = await fetch("/api/v1/me/devices", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { currentDeviceId: string | null; devices: DeviceItem[] };
    setCurrentId(data.currentDeviceId);
    setDevices(data.devices);
    router.refresh();
  }

  async function registerCurrentBrowser() {
    setBusyId("register");
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/v1/devices/register", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not register this browser.");
      setNotice("This browser is registered. Complete verification below.");
      await refreshList();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not register this browser.");
    } finally {
      setBusyId(null);
    }
  }

  async function verifyDevice(deviceId: string) {
    setBusyId(deviceId);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/me/devices/${deviceId}/verify`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string; verificationMethod?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not verify device.");
      setNotice(
        data.verificationMethod === "initial_onboarding"
          ? "First device verified. You can now set up Matrix room access inside a group."
          : "Device approved from your verified browser.",
      );
      await refreshList();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not verify device.");
    } finally {
      setBusyId(null);
    }
  }

  async function revokeDevice(deviceId: string) {
    setBusyId(`revoke:${deviceId}`);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/me/devices/${deviceId}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not revoke device.");
      setNotice("Device revoked and its active group grants were invalidated.");
      await refreshList();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not revoke device.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <section className="status-callout" style={{ margin: 0 }}>
        <span className="status-dot" style={{ background: currentDevice?.status === "verified" ? "#33a46e" : "#d9a94b" }} />
        {currentDevice?.status === "verified"
          ? "This browser device is verified for daily-code access. Open a group and enter today's code to start Matrix E2EE (Rust/WASM crypto, recovery key backup, and cross-signing) for that circle."
          : currentDevice?.status === "pending_verification"
            ? hasVerifiedDevice
              ? "This browser is pending verification. Open PrivateCircle on an already verified device to approve it."
              : "This is your first registered browser. Complete initial verification to unlock group setup on this device."
            : "This browser is not registered yet. Register it to track per-device daily access separately."}
      </section>

      {error && <p role="alert" className="form-error" style={{ margin: 0 }}>{error}</p>}
      {notice && <p role="status" style={{ margin: 0, color: "#116b4b", fontSize: 13 }}>{notice}</p>}

      {!currentDevice && (
        <div>
          <button className="button" disabled={busyId === "register"} onClick={registerCurrentBrowser}>
            {busyId === "register" ? "Registering…" : "Register this browser"}
          </button>
        </div>
      )}

      <div style={{ display: "grid", gap: 12 }}>
        {devices.length === 0 ? (
          <section className="feature">
            <p>No devices registered yet.</p>
          </section>
        ) : (
          devices.map((device) => {
            const canBootstrap = device.status === "pending_verification" && device.isCurrentDevice && !hasVerifiedDevice;
            const canApproveFromCurrent = device.status === "pending_verification" && !device.isCurrentDevice && currentDevice?.status === "verified";
            const statusLabel = device.status === "verified" ? "Verified" : device.status === "pending_verification" ? "Pending verification" : "Revoked";

            return (
              <section className="feature" key={device.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
                <div>
                  <h3 style={{ margin: 0 }}>
                    {device.label.slice(0, 56)}{device.isCurrentDevice ? " · This browser" : ""}
                  </h3>
                  <p style={{ marginTop: 6 }}>
                    Status: <strong>{statusLabel}</strong> · ID: <code>{device.platformDeviceId}</code>
                  </p>
                  <p style={{ marginTop: 4, fontSize: 12 }}>
                    Added {new Date(device.createdAt).toLocaleString()}
                    {device.verificationMethod ? ` · Method: ${device.verificationMethod.replaceAll("_", " ")}` : ""}
                  </p>
                </div>
                {device.status !== "revoked" && (
                  <div style={{ display: "flex", gap: 8 }}>
                    {(canBootstrap || canApproveFromCurrent) && (
                      <button
                        className="button"
                        disabled={busyId === device.id}
                        onClick={() => verifyDevice(device.id)}
                      >
                        {busyId === device.id ? "Verifying…" : canBootstrap ? "Verify this device" : "Approve device"}
                      </button>
                    )}
                    <button
                      className="button secondary"
                      disabled={busyId === `revoke:${device.id}`}
                      onClick={() => revokeDevice(device.id)}
                    >
                      {busyId === `revoke:${device.id}` ? "Revoking…" : "Revoke"}
                    </button>
                  </div>
                )}
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
