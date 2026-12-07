"use client";

/**
 * Accessible modal dialog: role="dialog", aria-modal, labelled by its
 * title. While open it traps keyboard focus (Tab/Shift+Tab cycle inside),
 * makes the page background inert (no focus, no pointer), and restores
 * focus to the trigger on close.
 * UAT-06: a visible X button in a sticky header; the backdrop never closes
 * the dialog. X, Cancel (any button marked data-modal-cancel) and Escape ask
 * for a discard confirmation when something was typed or changed inside
 * (detected from input/change events, or forced with the `dirty` prop), and
 * do nothing while a submission is pending (a button with aria-busy, or the
 * `pending` prop). A successful submit closes through the caller's own
 * state, so it never triggers the warning.
 * Focus is only set when the dialog opens; re-renders of the contained
 * form never reset the caret. Content scrolls on small viewports.
 * No portal dependency; rendered inline where used.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n/client";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/* Open modals, oldest first. Only the topmost one reacts to the keyboard, so one Escape never raises two discard questions. */
const openStack: object[] = [];

export function Modal(props: ModalProps) {
  /* Mounted only while open, so the unsaved-changes state starts clean every time. */
  return props.open ? <ModalInner {...props} /> : null;
}

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  dirty?: boolean;
  pending?: boolean;
  side?: boolean;
}

function ModalInner({
  title,
  onClose,
  children,
  footer,
  dirty: dirtyProp,
  pending: pendingProp,
  side = false,
}: ModalProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [touched, setTouched] = useState(false);
  const [confirming, setConfirming] = useState(false);
  /* Keep the latest values without re-running the open effect: the effect
   * depends only on `open`, so form re-renders never steal focus back. */
  const onCloseRef = useRef(onClose);
  const stateRef = useRef({ dirty: false, pendingProp: false, confirming: false });
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    stateRef.current = { dirty: dirtyProp ?? touched, pendingProp: !!pendingProp, confirming };
  });
  /* The one place that decides what "close" means. */
  const requestClose = useCallback(() => {
    const st = stateRef.current;
    if (st.pendingProp || ref.current?.querySelector('[aria-busy="true"]')) return;
    if (st.confirming) return;
    if (st.dirty) {
      setConfirming(true);
      return;
    }
    onCloseRef.current();
  }, []);

  useEffect(() => {
    const root = ref.current;
    const previous = document.activeElement as HTMLElement | null;

    /* Focus trap + Escape. Keyboard interaction outside the dialog is
     * impossible: Tab cycles within it and the background is inert. While
     * the discard question is shown, the trap is limited to that question. */
    const token = {};
    openStack.push(token);
    const onKey = (e: KeyboardEvent) => {
      if (openStack[openStack.length - 1] !== token) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        if (stateRef.current.confirming) setConfirming(false);
        else requestClose();
        return;
      }
      if (e.key !== "Tab" || !root) return;
      const scope = stateRef.current.confirming ? (root.querySelector<HTMLElement>('[role="alertdialog"]') ?? root) : root;
      const focusables = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      const outside = !scope.contains(active);
      if (e.shiftKey && (outside || active === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (outside || active === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);

    /* Inert background: every sibling of every ancestor up to <body> can
     * no longer receive focus or pointer events while the dialog is open. */
    const inerted: HTMLElement[] = [];
    let node: HTMLElement | null = root;
    while (node && node.parentElement) {
      for (const sibling of Array.from(node.parentElement.children)) {
        if (sibling !== node && sibling instanceof HTMLElement && !sibling.hasAttribute("inert")) {
          sibling.setAttribute("inert", "");
          inerted.push(sibling);
        }
      }
      node = node.parentElement;
    }

    /* First field of the content (not the X button), so typing can start at once. */
    (root?.querySelector<HTMLElement>(`[data-modal-body] ${FOCUSABLE.split(", ").join(", [data-modal-body] ")}`) ?? root?.querySelector<HTMLElement>(FOCUSABLE))?.focus();
    return () => {
      document.removeEventListener("keydown", onKey, true);
      for (const el of inerted) el.removeAttribute("inert");
      const at = openStack.indexOf(token);
      if (at >= 0) openStack.splice(at, 1);
      previous?.focus();
    };
  }, [requestClose]);

  return (
    <div
      ref={ref}
      className="fixed inset-0 z-50 flex overflow-y-auto bg-black/50 p-4"
      onClickCapture={(e) => {
        /* Cancel buttons of the forms go through the same guard as the X. */
        const el = (e.target as HTMLElement).closest?.("[data-modal-cancel]");
        if (el && ref.current?.contains(el)) {
          e.stopPropagation();
          e.preventDefault();
          requestClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="modal-dialog"
        inert={confirming || undefined}
        className={"relative w-full overflow-y-auto rounded-xl border border-border bg-surface shadow-xl " + (side ? "ms-auto h-full max-w-xl" : "m-auto max-h-[calc(100dvh-2rem)] max-w-lg")}
        onInputCapture={() => setTouched(true)}
        onChangeCapture={() => setTouched(true)}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 rounded-t-xl border-b border-border bg-surface px-6 py-4" data-testid="modal-header">
          <h2 className="text-lg font-semibold text-foreground">{title}</h2>
          <button
            type="button"
            onClick={requestClose}
            aria-label={t("forms.close")}
            data-testid="modal-close"
            className="-me-2 -mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="px-6 pt-4" data-modal-body>{children}</div>
        {footer ? <div className="flex justify-end gap-3 px-6 pb-6 pt-6">{footer}</div> : <div className="pb-6" />}
      </div>
      {confirming ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="modal-discard-title"
            aria-describedby="modal-discard-body"
            data-testid="modal-discard"
            className="w-full max-w-sm rounded-xl border border-border bg-surface p-6 shadow-xl"
          >
            <h3 id="modal-discard-title" className="text-base font-semibold text-foreground">{t("forms.discardTitle")}</h3>
            <p id="modal-discard-body" className="mt-2 text-sm text-foreground-muted">{t("forms.discardBody")}</p>
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                autoFocus
                data-testid="modal-discard-keep"
                onClick={() => setConfirming(false)}
                className="inline-flex h-10 items-center justify-center rounded-lg border border-border bg-surface px-4 text-sm font-semibold text-foreground hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent"
              >
                {t("forms.keepEditing")}
              </button>
              <button
                type="button"
                data-testid="modal-discard-confirm"
                onClick={() => {
                  setConfirming(false);
                  setTouched(false);
                  onCloseRef.current();
                }}
                className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-primary px-4 text-sm font-semibold text-white hover:bg-brand-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent"
              >
                {t("forms.discard")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
