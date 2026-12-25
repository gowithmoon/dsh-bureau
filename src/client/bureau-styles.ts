import { conversationStyles } from "./conversation-styles.js"
import { directoryStyles } from "./directory-styles.js"
import { roomWorkbenchStyles } from "./room-styles.js"

// Generate the same feedback primitives for each mounting surface without styling the other one.
export const bureauFeedbackStyles = (scope: ".bureau-workbench" | ".bureau-progress-tab") => `
${scope} .bureau-button {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 32px;
  padding: 4px 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: var(--dsw-font-xs-13);
  cursor: pointer;
}
${scope} .bureau-button:hover { background: var(--dsw-alias-interactive-bg-hover); }
${scope} .bureau-button:is(:disabled, [aria-disabled=true]) { opacity: .65; cursor: default; }
${scope} .bureau-button-ghost { border-color: transparent; background: none; }
${scope} .bureau-button-small { padding: 4px 8px; }
${scope} .bureau-button-icon { width: 32px; padding: 0; }
${scope} .bureau-button-primary, ${scope} .bureau-button-primary:hover {
  border-color: transparent;
  background: var(--dsw-alias-button-primary-fill);
  color: var(--dsw-alias-bg-base);
}
${scope} .bureau-button-primary:hover { opacity: .86; }
${scope} .bureau-button-danger { color: var(--dsw-alias-state-error-primary); }
${scope} .bureau-button-danger:hover { background: var(--dsw-alias-interactive-bg-hover-danger); }
${scope} .bureau-page-loading { margin: 20px 24px; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xs-13); }
${scope} .bureau-page-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 14px;
  margin: 20px 24px;
  padding: 10px 14px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-interactive-bg-hover-danger);
  color: var(--dsw-alias-label-primary);
  font: var(--dsw-font-xs-13);
}
`

// Mounted once by the Bureau page; migrated views can share these scoped primitives.
export const bureauStyles = `
${roomWorkbenchStyles}
.bureau-workbench {
  container: bureau-page / inline-size;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  min-width: 0;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
}
.bureau-workbench-body { position: relative; flex: 1; min-height: 0; overflow: auto; }
.bureau-topbar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 28px;
  min-height: 52px;
  padding-inline: 24px;
  border-bottom: 1px solid var(--dsw-alias-border-l2);
}
.bureau-wordmark { display: flex; flex: none; align-items: center; gap: 8px; margin: 0; font-size: var(--dsw-font-s-14-font-size); font-weight: 650; }
.bureau-sections { display: flex; align-self: stretch; gap: 2px; min-width: 0; overflow: auto; scrollbar-width: thin; }
.bureau-section-tab {
  position: relative;
  flex: none;
  max-width: 100%;
  padding: 0 12px;
  overflow: hidden;
  border: 0;
  background: none;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: var(--dsw-font-s-14-font-size);
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}
.bureau-section-tab:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.bureau-section-tab[aria-current] { color: var(--dsw-alias-label-primary); font-weight: 650; }
.bureau-section-tab[aria-current]::after {
  content: "";
  position: absolute;
  inset: auto 12px 0;
  height: 2px;
  background: var(--dsw-alias-button-primary-fill);
}
.bureau-workbench :is(.bureau-section-tab, .bureau-button, .bureau-input):focus-visible {
  outline: 2px solid var(--dsw-alias-link);
  outline-offset: 2px;
}
.bureau-workbench .bureau-section-tab:focus-visible { outline-offset: -4px; }
${bureauFeedbackStyles(".bureau-workbench")}
.bureau-segmented-filter {
  display: flex;
  flex: none;
  gap: 2px;
  padding: 2px;
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-interactive-bg-hover);
}
.bureau-workbench .bureau-segmented-filter button {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 5px 8px;
  border: 1px solid transparent;
  border-radius: var(--dsw-radius-xs);
  background: none;
  color: var(--dsw-alias-label-secondary);
  font: var(--dsw-font-xs-13);
  cursor: pointer;
}
.bureau-workbench .bureau-segmented-filter button[aria-pressed=true] {
  background: var(--dsw-alias-bg-layer-2);
  border-color: var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-primary);
  font-weight: 600;
}
.bureau-segmented-filter button span { color: var(--dsw-alias-label-secondary); }
.bureau-workbench .bureau-segmented-filter button:focus-visible { outline: 2px solid var(--dsw-alias-link); outline-offset: -2px; }
.bureau-inline-confirm { padding: 10px; border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-interactive-bg-hover-danger); }
.bureau-inline-confirm p { margin: 0 0 8px; font: var(--dsw-font-xs-13); }
.bureau-inline-confirm div { display: flex; flex-wrap: wrap; gap: 6px; }
.bureau-workbench .bureau-input {
  box-sizing: border-box;
  width: 100%;
  min-height: 34px;
  padding: 5px 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: var(--dsw-font-xs-13);
}
.bureau-workbench .bureau-input:focus { border-color: var(--dsw-alias-border-selected); }
.bureau-workbench .bureau-input[aria-invalid] { border-color: var(--dsw-alias-state-error-primary); }
.bureau-inline-status { margin: 0; font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-secondary); }
.bureau-inline-status:not(:empty) { margin-block-start: 12px; }

.bureau-settings { box-sizing: border-box; max-width: 1080px; padding: 20px 24px 40px; }
.bureau-settings-title { margin: 0; font-size: var(--dsw-font-base-16-font-size); font-weight: 650; }
.bureau-settings-help { margin: 4px 0 16px; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xs-13); }
.bureau-settings-layout { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); gap: 24px; align-items: start; }
.bureau-settings-labels { border-top: 1px solid var(--dsw-alias-border-l1); }
.bureau-settings-row {
  display: grid;
  grid-template-columns: minmax(74px, 6em) minmax(0, 1fr) minmax(82px, 8em) 32px;
  align-items: center;
  gap: 4px 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  font: var(--dsw-font-xs-13);
}
.bureau-settings-name { grid-column: 1; color: var(--dsw-alias-label-secondary); }
.bureau-settings-input { grid-column: 2; }
.bureau-settings-default { grid-column: 3; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); overflow-wrap: anywhere; }
.bureau-workbench .bureau-settings-reset { grid-column: 4; }
.bureau-settings-field-error { grid-column: 2 / -1; margin: 0; }
.bureau-settings-error { margin: 12px 0 0; }
.bureau-settings-field-error, .bureau-settings-error { color: var(--dsw-alias-state-error-primary); font: var(--dsw-font-xs-13); }
.bureau-settings-preview {
  min-width: 0;
  padding: 14px 16px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-card-fill);
}
.bureau-settings-preview h3 { margin: 0; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); font-weight: 550; }
.bureau-settings-preview-tabs, .bureau-settings-preview-samples { display: flex; flex-wrap: wrap; padding: 0; list-style: none; }
.bureau-settings-preview-tabs { gap: 8px 16px; margin: 8px 0 0; color: var(--dsw-alias-label-secondary); }
.bureau-settings-preview-tabs li, .bureau-settings-preview-samples li { min-width: 0; max-width: 100%; overflow-wrap: anywhere; }
.bureau-settings-preview-tabs [data-bureau-preview-current] { color: var(--dsw-alias-label-primary); font-weight: 650; text-decoration: underline; text-underline-offset: 5px; }
.bureau-settings-preview-samples { gap: 6px; margin: 12px 0 0; }
.bureau-settings-preview-samples li {
  box-sizing: border-box;
  padding: 3px 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-1);
  font: var(--dsw-font-xxs-12);
}
.bureau-settings-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-block-start: 16px; }
.bureau-settings-persona { margin-block-start: 24px; }
.bureau-settings-persona textarea { display: block; resize: vertical; }
.bureau-settings-persona .bureau-settings-title,
.bureau-settings-persona .bureau-settings-help { overflow-wrap: anywhere; }
.bureau-settings-persona-details { margin-block-start: 6px; }
.bureau-settings-persona-count { font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-secondary); }

@container bureau-page (max-width: 840px) {
  .bureau-settings-layout { grid-template-columns: minmax(0, 1fr); gap: 16px; }
}
@container bureau-page (max-width: 680px) {
  .bureau-topbar { gap: 8px; padding-inline: 12px 0; }
  .bureau-wordmark-name { display: none; }
  .bureau-section-tab { padding-inline: 8px; }
  .bureau-section-tab[aria-current]::after { inset-inline: 8px; }
  .bureau-settings { padding-inline: 16px; }
  .bureau-page-alert, .bureau-page-loading { margin-inline: 16px; }
}
@container bureau-page (max-width: 460px) {
  .bureau-settings-row { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 32px; gap: 6px 8px; }
  .bureau-settings-name { grid-column: 1 / -1; }
  .bureau-settings-input { grid-column: 1 / 3; grid-row: 2; }
  .bureau-settings-default { grid-column: 1 / -1; grid-row: 3; }
  .bureau-workbench .bureau-settings-reset { grid-column: 3; grid-row: 2; }
  .bureau-settings-field-error { grid-column: 1 / -1; }
}
${directoryStyles}
${conversationStyles}
`
