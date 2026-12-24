import { bureauFeedbackStyles } from "./bureau-styles.js"

export const progressTabStyles = `
${bureauFeedbackStyles(".bureau-progress-tab")}
.bureau-progress-tab {
  box-sizing: border-box;
  display: grid;
  align-content: start;
  gap: 10px;
  height: 100%;
  min-width: 0;
  overflow: auto;
  padding: 12px;
  color: var(--dsw-alias-label-primary);
  font: var(--dsw-font-xs-13);
  overflow-wrap: anywhere;
}
.bureau-progress-tab .bureau-progress-card {
  min-width: 0;
  padding: 10px 12px 14px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-card-fill);
}
.bureau-progress-tab .bureau-progress-heading {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 6px;
}
.bureau-progress-tab .bureau-progress-heading h3 { margin: 0; font: inherit; }
.bureau-progress-tab :is(.bureau-progress-title, .bureau-progress-fold) {
  padding: 0;
  border: 0;
  border-radius: var(--dsw-radius-xs);
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.bureau-progress-tab .bureau-progress-title { max-width: 100%; font-weight: 650; text-align: start; overflow-wrap: anywhere; }
.bureau-progress-tab .bureau-progress-title:hover { color: var(--dsw-alias-link); text-decoration: underline; }
.bureau-progress-tab .bureau-progress-fold { grid-column: 3; display: grid; place-items: center; width: 28px; height: 28px; }
.bureau-progress-tab .bureau-progress-fold:hover { background: var(--dsw-alias-interactive-bg-hover); }
.bureau-progress-tab button:focus-visible { outline: 2px solid var(--dsw-alias-link); outline-offset: 2px; }
.bureau-progress-tab .bureau-progress-count { color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); font-variant-numeric: tabular-nums; }
.bureau-progress-tab .bureau-progress-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.bureau-progress-tab .bureau-progress-meter { display: flex; gap: 2px; margin-block: 6px 0; }
.bureau-progress-tab .bureau-progress-meter span { flex: 1; height: 4px; border-radius: 2px; background: currentColor; }
.bureau-progress-tab [data-status=pending] { color: var(--dsw-alias-label-tertiary); }
.bureau-progress-tab .bureau-progress-meter [data-status=pending] { color: var(--dsw-alias-state-idle-primary); }
.bureau-progress-tab [data-status=running] { color: var(--dsw-alias-state-business-primary); }
.bureau-progress-tab [data-status=done] { color: var(--dsw-alias-state-success-primary); }
.bureau-progress-tab [data-status=blocked] { color: var(--dsw-alias-state-warn-primary); }
.bureau-progress-tab [data-status=failed] { color: var(--dsw-alias-state-error-primary); }
.bureau-progress-tab .bureau-progress-steps { display: grid; gap: 8px; margin: 12px 0 0; padding: 0; list-style: none; }
.bureau-progress-tab .bureau-progress-step { display: grid; grid-template-columns: 14px minmax(0, 1fr); gap: 8px; }
.bureau-progress-tab .bureau-progress-step-icon { display: grid; margin-block-start: 2px; }
.bureau-progress-tab .bureau-progress-step[aria-current=step] .bureau-progress-step-title { font-weight: 650; }
.bureau-progress-tab .bureau-progress-step-status { padding-inline-start: 4px; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); }
.bureau-progress-tab .bureau-progress-step-detail { margin: 3px 0 0; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); white-space: pre-wrap; }
.bureau-progress-tab .bureau-progress-no-steps { margin: 6px 0 0; color: var(--dsw-alias-label-secondary); }
.bureau-progress-tab .bureau-progress-empty {
  display: grid;
  justify-items: center;
  gap: 6px;
  padding: 36px 12px;
  color: var(--dsw-alias-label-secondary);
  text-align: center;
}
.bureau-progress-tab .bureau-progress-empty p { margin: 0; }
.bureau-progress-tab .bureau-page-alert { margin: 0; padding: 10px 12px; }
.bureau-progress-tab .bureau-page-loading { margin: 4px 0; }
`
