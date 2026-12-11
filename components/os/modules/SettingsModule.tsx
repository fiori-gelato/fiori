"use client";

import { useEffect, useRef, useState } from "react";
import {
  CloudDownload,
  CloudUpload,
  Copy,
  Download,
  Eye,
  EyeOff,
  LogOut,
  MailCheck,
  RefreshCw,
  Smartphone,
  Trash2,
  Upload,
} from "lucide-react";
import { useVault, CONFIRM_EMAIL } from "../VaultProvider";
import { Card, Field, SectionTitle } from "../ui";
import { dateLabel } from "@/lib/os/format";
import { parseSheetId } from "@/lib/os/sheets";
import {
  NEEDS_SETUP,
  PROJECT_PAUSED,
  SETUP_SQL,
  resendConfirmation,
} from "@/lib/os/cloud";

/** Supabase hands failures back in the URL fragment when a confirmation link
 *  is stale, so the page can say what went wrong instead of looking blank. */
function hashError(): string {
  if (typeof window === "undefined") return "";
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const code = hash.get("error_code");
  if (!code) return "";
  window.history.replaceState(null, "", window.location.pathname);
  return code.includes("expired")
    ? "That confirmation link had expired. Make the account again below, or use “Send the link again”."
    : (hash.get("error_description") ?? "").replace(/\+/g, " ") ||
        "The confirmation link didn't work.";
}

export default function SettingsModule() {
  const {
    vault,
    update,
    exportBackup,
    importBackup,
    lock,
    wipe,
    syncUp,
    syncDown,
    syncState,
    syncMessage,
    syncNow,
    account,
    cloudRegister,
    cloudLogin,
    cloudLogout,
    remembered,
    setStayUnlocked,
  } = useVault();
  const fileRef = useRef<HTMLInputElement>(null);
  const [toast, setToast] = useState("");
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [busy, setBusy] = useState("");
  const [pullPass, setPullPass] = useState("");
  const [showPull, setShowPull] = useState(false);
  if (!vault) return null;

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 2600);
  }

  return (
    <div className="os-stack" style={{ maxWidth: 720 }}>
      <Card pad>
        <SectionTitle>Business</SectionTitle>
        <div className="os-row">
          <Field label="Business name">
            <input
              className="os-input"
              value={vault.settings.businessName}
              onChange={(e) =>
                update((d) => void (d.settings.businessName = e.target.value))
              }
            />
          </Field>
          <Field label="Capital loan">
            <input
              className="os-input"
              type="number"
              value={vault.settings.loanCapital}
              onChange={(e) =>
                update((d) => void (d.settings.loanCapital = Number(e.target.value)))
              }
            />
          </Field>
        </div>
        <Field label="Theme">
          <select
            className="os-select"
            value={vault.settings.theme}
            onChange={(e) =>
              update(
                (d) =>
                  void (d.settings.theme = e.target.value as "light" | "dark" | "system")
              )
            }
          >
            <option value="system">Match my device</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </Field>
      </Card>

      <Card pad>
        <SectionTitle>Sync across devices</SectionTitle>
        {account ? (
          <>
            <p className="os-small os-muted">
              Signed in as <strong>{account.email}</strong>. Every change is
              saved to the cloud a few seconds later and picked up by your other
              devices when you open them.
            </p>
            <div className="os-flex">
              <span className="os-chip">
                {syncState === "syncing"
                  ? "Syncing…"
                  : syncState === "error"
                    ? "Needs attention"
                    : "Up to date"}
              </span>
              {syncMessage && <span className="os-small os-muted">{syncMessage}</span>}
              <button
                className="os-btn os-btn--ghost os-btn--sm"
                onClick={() => void syncNow()}
              >
                <RefreshCw size={13} /> Sync now
              </button>
              <button
                className="os-btn os-btn--ghost os-btn--sm os-right"
                onClick={async () => {
                  await cloudLogout();
                  flash("Signed out of sync on this device.");
                }}
              >
                Sign out
              </button>
            </div>
            {syncMessage === NEEDS_SETUP && <SetupSql />}
            {syncMessage === PROJECT_PAUSED && <PausedNote />}
            <p className="os-small os-muted" style={{ marginTop: 12 }}>
              What reaches the cloud is encrypted with your passphrase, so the
              database holds nothing readable. On a new device, sign in here and
              enter the same passphrase.
            </p>
          </>
        ) : (
          <LinkAccount onDone={flash} />
        )}
      </Card>

      <InstallCard />

      <Card pad>
        <SectionTitle>Google Drive (optional)</SectionTitle>
        <p className="os-small os-muted">
          A second copy in your own Drive, taken by hand. Not needed if you are
          signed in above.
        </p>
        {!vault.settings.driveClientId ? (
          <p className="os-small" style={{ color: "var(--os-caramel)" }}>
            Add a Google OAuth client ID under Documents → Google sign-in setup
            first.
          </p>
        ) : (
          <>
            <div className="os-flex">
              <button
                className="os-btn"
                disabled={!!busy}
                onClick={async () => {
                  setBusy("up");
                  try {
                    flash(await syncUp(vault.settings.driveClientId!));
                  } catch (e) {
                    flash(e instanceof Error ? e.message : "Backup failed.");
                  } finally {
                    setBusy("");
                  }
                }}
              >
                <CloudUpload size={15} />
                {busy === "up" ? "Backing up…" : "Back up to Drive"}
              </button>
              <button
                className="os-btn os-btn--ghost"
                disabled={!!busy}
                onClick={() => setShowPull((v) => !v)}
              >
                <CloudDownload size={15} /> Pull from Drive
              </button>
            </div>
            {showPull && (
              <div style={{ marginTop: 12 }}>
                <Field label="Passphrase used on the other device">
                  <input
                    className="os-input"
                    type="password"
                    value={pullPass}
                    onChange={(e) => setPullPass(e.target.value)}
                  />
                </Field>
                <button
                  className="os-btn os-btn--sm"
                  disabled={!pullPass || !!busy}
                  onClick={async () => {
                    setBusy("down");
                    try {
                      flash(await syncDown(vault.settings.driveClientId!, pullPass));
                      setPullPass("");
                      setShowPull(false);
                    } catch (e) {
                      flash(e instanceof Error ? e.message : "Restore failed.");
                    } finally {
                      setBusy("");
                    }
                  }}
                >
                  {busy === "down" ? "Restoring…" : "Replace this device's data"}
                </button>
                <p className="os-small os-muted" style={{ marginTop: 8 }}>
                  This overwrites what is on this device with the Drive copy — back
                  up here first if this device has newer work.
                </p>
              </div>
            )}
          </>
        )}
      </Card>

      <Card pad>
        <SectionTitle>Website stock</SectionTitle>
        <p className="os-small os-muted">
          The cup count the website sells against lives in a Google Sheet, and
          a paid order takes its cups off by itself. Link it and Fiori OS reads
          the same count and posts its own sales and batches back, so there is
          one number rather than two that drift apart.
        </p>
        <div className="os-row">
          <Field label="Sheet id or link">
            <input
              className="os-input"
              value={vault.settings.stockSheetId ?? ""}
              placeholder="https://docs.google.com/spreadsheets/d/…"
              onChange={(e) =>
                update((d) => {
                  d.settings.stockSheetId = parseSheetId(e.target.value) ?? undefined;
                })
              }
            />
          </Field>
          <Field label="Google client ID">
            <input
              className="os-input"
              value={vault.settings.driveClientId ?? ""}
              placeholder="…apps.googleusercontent.com"
              onChange={(e) =>
                update((d) => void (d.settings.driveClientId = e.target.value.trim()))
              }
            />
          </Field>
        </div>
        <label className="os-check">
          <input
            type="checkbox"
            checked={!!vault.settings.stockSheetLinked}
            disabled={!vault.settings.stockSheetId || !vault.settings.driveClientId}
            onChange={(e) =>
              update((d) => void (d.settings.stockSheetLinked = e.target.checked))
            }
          />
          <span>
            Keep the sheet in step
            <span className="os-small os-muted">
              {" "}
              — a sale taken out of the freezer takes its cups off the sheet,
              and a production batch puts them back on.
            </span>
          </span>
        </label>
        <p className="os-small os-muted" style={{ marginTop: 10, marginBottom: 0 }}>
          Signing in asks for permission to your spreadsheets. Google has no
          way to grant one named sheet it did not create, so pick the account
          that holds this one and nothing more.
          {vault.pendingStock.length > 0 && (
            <>
              {" "}
              <strong>
                {vault.pendingStock.length} change
                {vault.pendingStock.length === 1 ? "" : "s"} waiting to go out.
              </strong>
            </>
          )}
        </p>
      </Card>

      <Card pad>
        <SectionTitle>Backup file</SectionTitle>
        <p className="os-small os-muted">
          Your data lives encrypted on this device only. Export a backup, save it
          to Drive, then open it on your phone — on a device with no vault yet,
          the unlock screen offers <strong>Already have a backup?</strong>. The
          exported file is encrypted, so it needs this same passphrase.
          {vault.settings.lastBackupAt && (
            <>
              {" "}
              Last export:{" "}
              <strong>{dateLabel(vault.settings.lastBackupAt.slice(0, 10))}</strong>.
            </>
          )}
        </p>
        <div className="os-flex">
          <button
            className="os-btn"
            onClick={() => {
              exportBackup();
              flash("Backup downloaded — save it to Drive");
            }}
          >
            <Download size={15} /> Export backup
          </button>
          <button
            className="os-btn os-btn--ghost"
            onClick={() => fileRef.current?.click()}
          >
            <Upload size={15} /> Restore from backup
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const ok = importBackup(await file.text());
              flash(ok ? "Backup restored" : "That file could not be read");
              e.target.value = "";
            }}
          />
        </div>
      </Card>

      <Card pad>
        <SectionTitle>Security</SectionTitle>
        <p className="os-small os-muted">
          The vault is encrypted with AES-GCM using a key stretched from your
          passphrase. Business documents carry a second password, set the first
          time you open that section.
        </p>
        <label className="os-check" style={{ marginBottom: 12 }}>
          <input
            type="checkbox"
            checked={remembered}
            onChange={async (e) => {
              const on = e.target.checked;
              await setStayUnlocked(on);
              flash(
                on
                  ? "This device will open without asking."
                  : "You'll be asked for the passphrase on this device again."
              );
            }}
          />
          <span>
            Stay unlocked on this device
            <span className="os-small os-muted">
              {" "}
              — Fiori OS opens straight to the dashboard here. Your data stays
              encrypted and other devices still need the passphrase once.
            </span>
          </span>
        </label>
        <div className="os-flex">
          <button className="os-btn os-btn--ghost" onClick={() => void lock()}>
            <LogOut size={15} /> Lock now
          </button>
          {!confirmWipe ? (
            <button
              className="os-btn os-btn--danger os-btn--sm os-right"
              onClick={() => setConfirmWipe(true)}
            >
              <Trash2 size={13} /> Erase everything
            </button>
          ) : (
            <span className="os-flex os-right">
              <span className="os-small">Erase all data on this device?</span>
              <button
                className="os-btn os-btn--ghost os-btn--sm"
                onClick={() => setConfirmWipe(false)}
              >
                Cancel
              </button>
              <button
                className="os-btn os-btn--danger os-btn--sm"
                onClick={() => wipe()}
              >
                Erase
              </button>
            </span>
          )}
        </div>
      </Card>

      {toast && <div className="os-toast">{toast}</div>}
    </div>
  );
}

/**
 * Creating the sign-in for work that is already here.
 *
 * The case after a backup is opened: the vault is on this device but has no
 * account behind it. One email and one password makes or joins one, re-seals
 * what is open, and sends it up.
 */
function LinkAccount({ onDone }: { onDone: (msg: string) => void }) {
  const { linkAccount, syncMessage } = useVault();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  return (
    <>
      <p className="os-small os-muted">
        Your work is on this device but has no sign-in yet. Choose an email and
        a password and it will be saved to the cloud, so the same two open it
        on your phone and anywhere else.
      </p>
      {syncMessage === PROJECT_PAUSED && <PausedNote />}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setBusy(true);
          try {
            const msg = await linkAccount(email.trim().toLowerCase(), password);
            onDone(msg || "Saved. This work is now on your account.");
          } catch (err) {
            setError(err instanceof Error ? err.message : "That didn't work.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="os-row">
          <Field label="Email">
            <input
              className="os-input"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Password">
            <span className="os-reveal" style={{ display: "block" }}>
              <input
                className="os-input"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? "Hide password" : "Show password"}
              >
                {show ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </span>
          </Field>
        </div>
        {error && (
          <p className="os-small" style={{ color: "var(--os-danger)" }}>
            {error}
          </p>
        )}
        <button className="os-btn" disabled={busy || !email || password.length < 8}>
          {busy ? "Saving…" : "Save my work to the cloud"}
        </button>
      </form>
    </>
  );
}

/**
 * A free Supabase project sleeps after about a week idle, and waking it is a
 * button in their dashboard that nobody would guess at from an error message.
 */
function PausedNote() {
  const { exportBackup, syncNow } = useVault();
  const [saved, setSaved] = useState(false);
  return (
    <div className="os-note" style={{ marginTop: 12 }}>
      <p className="os-small">
        <strong>Your work is safe.</strong> Everything is stored on this device
        and none of it has gone anywhere — only the copy that carries it between
        your devices is asleep. Free Supabase projects pause after about a week
        without use.
      </p>
      <p className="os-small">
        1. Go to <strong>supabase.com/dashboard</strong> and open the project
        <br />
        2. Press <strong>Restore project</strong> and give it a couple of
        minutes
        <br />
        3. Come back here and press <strong>Sync now</strong>
      </p>
      <p className="os-small os-muted">
        Restoring keeps the data that was there. Opening Fiori OS counts as use,
        so a project in weekly use does not pause.
      </p>
      <div className="os-flex">
        <button
          type="button"
          className="os-btn os-btn--ghost os-btn--sm"
          onClick={() => {
            exportBackup();
            setSaved(true);
          }}
        >
          <Download size={13} /> {saved ? "Backup saved" : "Save a backup first"}
        </button>
        <button
          type="button"
          className="os-btn os-btn--ghost os-btn--sm"
          onClick={() => void syncNow()}
        >
          <RefreshCw size={13} /> Try again
        </button>
      </div>
    </div>
  );
}

/**
 * Putting Fiori OS on a phone's home screen.
 *
 * iOS only offers this from Safari's share sheet and gives a page no way to
 * ask for it, so the steps have to be written out. Android and desktop Chrome
 * fire an event that can be turned into a button, which is used when it comes.
 */
function InstallCard() {
  const [prompt, setPrompt] = useState<Event | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    setInstalled(
      window.matchMedia("(display-mode: standalone)").matches ||
        /* iOS reports it here rather than through the media query. */
        (window.navigator as { standalone?: boolean }).standalone === true
    );
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  return (
    <Card pad>
      <SectionTitle>Put it on your phone</SectionTitle>
      {installed ? (
        <p className="os-small os-muted">
          <Smartphone size={14} style={{ verticalAlign: "-2px" }} /> Running from
          the home screen. It opens without a browser bar and works with no
          signal — anything recorded offline goes up next time you have one.
        </p>
      ) : (
        <>
          <p className="os-small os-muted">
            Fiori OS installs straight from the web — its own icon, full screen,
            no browser bar, and it opens with no signal. There is nothing to
            download from the App Store.
          </p>
          {prompt ? (
            <button
              className="os-btn"
              onClick={async () => {
                const p = prompt as Event & {
                  prompt: () => Promise<void>;
                  userChoice: Promise<{ outcome: string }>;
                };
                await p.prompt();
                await p.userChoice;
                setPrompt(null);
              }}
            >
              <Smartphone size={15} /> Install Fiori OS
            </button>
          ) : (
            <ol className="os-steps os-small">
              <li>
                Open this page in <strong>Safari</strong> on your iPhone — on
                iOS, only Safari can do this.
              </li>
              <li>
                Tap <strong>Share</strong>, the square with the arrow out of it.
              </li>
              <li>
                Scroll down, tap <strong>Add to Home Screen</strong>, then{" "}
                <strong>Add</strong>.
              </li>
              <li>
                Open the new <strong>Fiori</strong> icon, set your passphrase,
                then sign in under Sync to pull everything down.
              </li>
            </ol>
          )}
        </>
      )}
    </Card>
  );
}

/** The table and its access rules have to exist before anything can be stored,
 *  and it is a one-off, so the SQL is put on screen ready to copy rather than
 *  left in a file nobody will find. */
function SetupSql() {
  const [copied, setCopied] = useState(false);
  return (
    <div className="os-note" style={{ marginTop: 12 }}>
      <p className="os-small">
        <strong>One thing left to do, once.</strong> Open your Supabase project
        → <strong>SQL Editor</strong> → <strong>New query</strong>, paste this
        in, and press <strong>Run</strong>. Then come back and press{" "}
        <strong>Sync now</strong>.
      </p>
      <pre className="os-sql">{SETUP_SQL}</pre>
      <button
        type="button"
        className="os-btn os-btn--ghost os-btn--sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(SETUP_SQL);
            setCopied(true);
            setTimeout(() => setCopied(false), 2400);
          } catch {
            setCopied(false);
          }
        }}
      >
        <Copy size={13} /> {copied ? "Copied" : "Copy the SQL"}
      </button>
    </div>
  );
}

