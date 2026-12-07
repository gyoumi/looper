"use client";

import { useEffect, useId, useRef } from "react";
import styles from "./loop-layout.module.css";

export function PromptDialog({
  open,
  title,
  value,
  onChange,
  onSave,
  onCancel,
}: {
  open: boolean;
  title: string;
  value: string;
  onChange: (next: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }
    const node = dialog.current;
    if (!node) {
      return;
    }
    if (!node.open) {
      node.showModal();
    }
    const field = box.current;
    field?.focus();
    if (field) {
      const end = field.value.length;
      field.setSelectionRange(end, end);
    }
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <dialog
      ref={dialog}
      className={styles.promptDialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <div className={styles.promptDialogInner}>
        <div className={styles.promptDialogTop}>
          <h2 id={titleId} className={styles.promptDialogTitle}>
            {title}
          </h2>
          <button type="button" className={styles.done} onClick={onCancel}>
            Close
          </button>
        </div>
        <textarea
          ref={box}
          className={styles.promptDialogBox}
          value={value}
          rows={16}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              onCancel();
            }
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              onSave();
            }
          }}
        />
        <div className={styles.promptDialogActions}>
          <button type="button" className={styles.done} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className={styles.promptSave} onClick={onSave}>
            Save
          </button>
        </div>
      </div>
    </dialog>
  );
}
