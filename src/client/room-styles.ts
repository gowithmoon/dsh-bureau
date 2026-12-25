export const roomWorkbenchStyles = `
.bureau-workbench .bureau-rooms {
  position: relative;
  display: grid;
  grid-template-columns: 264px minmax(0, 1fr) 300px;
  height: 100%;
  min-height: 0;
}
.bureau-room-sidebar, .bureau-room-thread, .bureau-room-inspector {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.bureau-room-sidebar { border-inline-end: 1px solid var(--dsw-alias-border-l1); }
.bureau-room-filters { margin: 12px; }
.bureau-room-list { overflow: auto; margin: 0; padding: 0 8px 12px; list-style: none; }
.bureau-rooms .bureau-room-row {
  display: grid;
  gap: 4px;
  width: 100%;
  padding: 10px 12px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  color: var(--dsw-alias-label-primary);
  background: none;
  text-align: start;
  font: var(--dsw-font-xs-13);
  cursor: pointer;
}
.bureau-rooms .bureau-room-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.bureau-rooms .bureau-room-row[aria-current=true] { background: var(--dsw-alias-interactive-bg-active); }
.bureau-rooms :is(.bureau-room-row, summary):focus-visible {
  outline: 2px solid var(--dsw-alias-link);
  outline-offset: -2px;
}
.bureau-room-row-top, .bureau-room-row-step { display: flex; min-width: 0; gap: 6px; align-items: baseline; }
.bureau-room-row-top strong { flex: 1; font-weight: 600; }
.bureau-room-row-step { align-items: center; }
.bureau-room-row :is(strong, .bureau-room-row-step-title) { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bureau-room-row-approval { display: inline-flex; flex: none; align-items: center; gap: 4px; margin-inline-start: auto; }
.bureau-room-row-top time, .bureau-room-row-step, .bureau-room-list-note {
  color: var(--dsw-alias-label-secondary);
  font: var(--dsw-font-xxs-12);
}
.bureau-room-sidebar :is(.bureau-inline-status:not(:empty), .bureau-room-list-note) { margin: 4px 16px 12px; overflow-wrap: anywhere; }
.bureau-room-thread { overflow: hidden; }
.bureau-room-thread-header { display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: 8px; padding: 14px 24px 6px; }
.bureau-room-thread-header h2, .bureau-room-inspector-header h2 { min-width: 0; margin: 0; font-size: var(--dsw-font-base-16-font-size); font-weight: 650; overflow-wrap: anywhere; }
.bureau-room-thread-meta, .bureau-room-readonly {
  display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 4px 24px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xs-13);
}
.bureau-room-meta-workspace { display: inline-flex; align-items: center; gap: 6px; overflow-wrap: anywhere; }
.bureau-room-meta-workspace svg { flex: none; }
.bureau-workbench .bureau-rooms .bureau-room-owner-link {
  background: none; border: 0; border-radius: var(--dsw-radius-xs); padding: 1px 0; text-align: start;
  color: var(--dsw-alias-link); font: inherit; cursor: pointer; overflow-wrap: anywhere;
}
.bureau-room-owner-link:disabled { opacity: .55; cursor: default; }
.bureau-room-owner-link:hover:not(:disabled) { text-decoration: underline; }
.bureau-room-readonly { padding-block: 8px; background: var(--dsw-alias-bg-layer-1); }
.bureau-room-readonly > span:first-child { flex: 1; }
.bureau-room-thread > :is(.bureau-inline-status:not(:empty), .bureau-room-list-note) { margin: 6px 24px; }
.bureau-workbench .bureau-rooms .bureau-room-rename-trigger { padding: 4px; }
.bureau-room-rename { display: flex; flex: 1; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 120px; }
.bureau-rooms .bureau-room-rename .bureau-input { flex: 1 1 120px; width: auto; min-width: 0; }
.bureau-room-timeline { flex: 1; min-height: 0; overflow: auto; overflow-anchor: none; padding: 14px 24px 20px; overflow-wrap: anywhere; }
.bureau-rooms .bureau-room-timeline:focus-visible { outline: 2px solid var(--dsw-alias-link); outline-offset: -2px; }
.bureau-room-older { display: flex; justify-content: center; margin-block-end: 8px; }
.bureau-room-message-list { display: grid; gap: 14px; margin: 0; padding: 0; list-style: none; }
.bureau-room-day, .bureau-room-system-message, .bureau-room-messages-empty {
  text-align: center; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12);
}
.bureau-room-day { display: flex; align-items: center; gap: 10px; }
.bureau-room-day::before, .bureau-room-day::after { content: ""; flex: 1; border-top: 1px solid var(--dsw-alias-border-l1); }
.bureau-room-system-message { white-space: pre-wrap; }
.bureau-room-system-message time { margin-inline-start: 6px; }
.bureau-room-message { display: flex; align-items: flex-start; gap: 10px; }
.bureau-room-message .bureau-room-avatar { width: 30px; height: 30px; font: var(--dsw-font-xs-13); font-weight: 650; }
.bureau-room-avatar-deleted { opacity: .55; }
.bureau-room-message-main { flex: 1; min-width: 0; }
.bureau-room-message-meta { display: flex; align-items: baseline; gap: 4px 8px; flex-wrap: wrap; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); }
.bureau-room-message-meta strong { color: var(--dsw-alias-label-primary); font: var(--dsw-font-xs-13); font-weight: 650; }
.bureau-room-message-meta time { margin-inline-start: auto; }
.bureau-room-message-text { margin: 4px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.bureau-room-message-report .bureau-room-message-text, .bureau-room-message-error .bureau-room-message-text {
  margin-block-start: 6px; padding: 10px 12px; border-radius: var(--dsw-radius-sm);
}
.bureau-room-message-report .bureau-room-message-text { background: var(--dsw-alias-card-fill); border: 1px solid var(--dsw-alias-border-l1); }
.bureau-room-message-error .bureau-room-message-text { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); }
.bureau-room-message-badge { display: inline-flex; align-items: center; gap: 3px; color: var(--dsw-alias-state-business-primary); font-weight: 650; }
.bureau-room-message-error .bureau-room-message-badge { color: var(--dsw-alias-state-error-primary); }
.bureau-room-mention { background: var(--dsw-alias-state-business-tertiary); color: var(--dsw-alias-state-business-primary); border-radius: var(--dsw-radius-xs); }
.bureau-room-warnings { flex: none; max-height: 22%; overflow: auto; padding: 4px 24px; background: var(--dsw-alias-state-warn-tertiary); }
.bureau-room-warnings p { margin: 4px 0; color: var(--dsw-alias-label-primary); font: var(--dsw-font-xs-13); overflow-wrap: anywhere; }
.bureau-room-compose { flex: none; position: relative; padding: 12px 24px 14px; border-top: 1px solid var(--dsw-alias-border-l1); }
.bureau-room-compose textarea {
  box-sizing: border-box; width: 100%; display: block; max-height: 120px; resize: vertical; padding: 9px 10px;
  font: inherit; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
}
.bureau-room-compose textarea:focus-visible, .bureau-room-owner-link:focus-visible { outline: 2px solid var(--dsw-alias-link); outline-offset: 1px; }
.bureau-room-compose-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 10px; margin-top: 8px; }
.bureau-room-wake-preview { flex: 1 1 130px; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xs-13); overflow-wrap: anywhere; }
.bureau-room-send-key { margin-inline-start: auto; font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-secondary); }
.bureau-workbench .bureau-rooms .bureau-room-send { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-bg-base); }
.bureau-room-send-error { font: var(--dsw-font-xs-13); color: var(--dsw-alias-state-error-primary); margin: 5px 0 0; }
.bureau-room-mentions {
  position: absolute; inset: auto 24px calc(100% - 8px); z-index: 2; max-height: min(180px, 32vh); overflow: auto;
  list-style: none; margin: 0; padding: 4px; border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2); border-radius: var(--dsw-radius-sm); box-shadow: var(--dsw-shadow-lv3);
}
.bureau-rooms .bureau-room-mentions button {
  display: flex; align-items: center; gap: 8px; width: 100%; border: 0; background: none; text-align: start;
  padding: 6px 8px; color: var(--dsw-alias-label-primary); font: var(--dsw-font-xs-13); cursor: pointer; overflow-wrap: anywhere;
}
.bureau-room-mentions .bureau-room-avatar { width: 22px; height: 22px; font-weight: 650; }
.bureau-room-mention-meta { color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); }
.bureau-rooms .bureau-room-mentions :is(button:hover, li[aria-selected=true] button) { background: var(--dsw-alias-interactive-bg-hover); }
.bureau-rooms .bureau-room-inspector-toggle { margin-inline-start: auto; flex: none; }
.bureau-workbench .bureau-rooms :is(.bureau-room-back, .bureau-room-inspector-toggle, .bureau-room-approval-toggle), .bureau-room-inspector-header { display: none; }
.bureau-room-inspector { overflow: auto; border-inline-start: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); }
.bureau-room-inspector-panel { padding: 16px 20px; flex: none; overflow-wrap: anywhere; }
.bureau-room-inspector-panel + .bureau-room-inspector-panel { border-top: 1px solid var(--dsw-alias-border-l1); }
.bureau-room-inspector-panel h3, .bureau-room-progress summary { margin: 0; font: var(--dsw-font-xs-13); font-weight: 650; }
.bureau-room-inspector-panel h3 { display: flex; align-items: center; gap: 6px; margin-block-end: 12px; }
.bureau-room-progress summary { display: flex; align-items: center; gap: 8px; min-height: 24px; cursor: pointer; }
.bureau-room-progress summary::-webkit-details-marker { display: none; }
.bureau-room-progress summary::after {
  content: "";
  width: 6px;
  height: 6px;
  border: solid var(--dsw-alias-label-secondary);
  border-width: 0 1.5px 1.5px 0;
  transform: rotate(-45deg);
}
.bureau-room-progress[open] summary::after { transform: rotate(45deg); }
.bureau-room-progress summary > span:first-child { margin-inline-end: auto; }
.bureau-room-progress-count, .bureau-room-progress-updated, .bureau-room-person-title, .bureau-room-progress-state {
  color: var(--dsw-alias-label-secondary);
  font: var(--dsw-font-xxs-12);
}
.bureau-room-progress-updated { margin: 12px 0 0; }
.bureau-room-progress-steps, .bureau-room-people { display: grid; gap: 9px; padding: 0; margin: 12px 0 0; list-style: none; }
.bureau-room-progress-steps li { display: grid; grid-template-columns: 14px minmax(0, 1fr); gap: 8px; font: var(--dsw-font-xs-13); }
.bureau-room-progress-steps svg { margin-block-start: 3px; }
.bureau-room-progress-steps p { margin: 4px 0 0; white-space: pre-wrap; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); }
.bureau-room-progress-state { display: inline-block; margin-inline-start: 6px; }
.bureau-room-step-icon { flex: none; }
.bureau-room-step-pending { color: var(--dsw-alias-state-idle-primary); }
.bureau-room-step-running { color: var(--dsw-alias-state-business-primary); }
.bureau-room-step-done { color: var(--dsw-alias-state-success-primary); }
.bureau-room-step-blocked { color: var(--dsw-alias-state-warn-primary); }
.bureau-room-step-failed { color: var(--dsw-alias-state-error-primary); }
.bureau-room-people li { display: flex; align-items: center; gap: 8px; font: var(--dsw-font-xs-13); }
.bureau-room-person-title { margin-inline-start: 6px; }
.bureau-room-person-info { min-width: 0; }
.bureau-room-person-activity { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; margin-block-start: 3px; }
.bureau-room-person-status, .bureau-room-person-queue {
  font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-secondary);
}
.bureau-room-person-status { display: inline-flex; align-items: flex-start; gap: 4px; min-width: 0; }
.bureau-room-person-status svg { margin-block-start: 1px; }
.bureau-room-person-elapsed { margin-inline-start: .25em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.bureau-workbench .bureau-rooms button.bureau-room-person-status {
  border: 0; border-radius: var(--dsw-radius-xs); background: none; min-height: 32px; padding: 4px 0; text-align: start;
  flex-wrap: wrap; align-items: center; color: var(--dsw-alias-link); cursor: pointer;
}
.bureau-room-person-action { text-decoration: underline; }
.bureau-room-person-feedback { margin: 4px 0 0; font: var(--dsw-font-xxs-12); }
.bureau-room-person-feedback[role=alert] { color: var(--dsw-alias-state-error-primary); }
.bureau-room-person-status:focus-visible, .bureau-room-people li:focus-visible { outline: 2px solid var(--dsw-alias-link); outline-offset: 2px; }
.bureau-room-person-status[aria-disabled=true] { opacity: .55; cursor: default; }
.bureau-room-avatar {
  display: grid;
  place-items: center;
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--dsw-alias-bg-layer-2);
  background: color-mix(in srgb, var(--bureau-room-member-color, var(--dsw-alias-bg-layer-2)) 25%, var(--dsw-alias-bg-layer-2));
  color: var(--dsw-alias-label-primary);
}
.bureau-room-avatar-coordinator { background: var(--dsw-alias-state-business-tertiary); color: var(--dsw-alias-state-business-primary); }
.bureau-room-avatar-user { background: color-mix(in srgb, var(--dsw-alias-label-secondary) 15%, transparent); color: var(--dsw-alias-label-secondary); }
.bureau-room-facts { display: grid; gap: 4px; margin: 0; font: var(--dsw-font-xs-13); }
.bureau-room-facts dt { color: var(--dsw-alias-label-secondary); }
.bureau-room-facts dd { margin: 0; }
.bureau-room-facts dd + dt { margin-block-start: 6px; }
.bureau-room-workspace { font-family: var(--ds-font-family-code); }
.bureau-room-inspector-end { margin-block-start: auto; }
.bureau-room-inspector-actions { display: flex; flex-wrap: wrap; gap: 8px; }

@container bureau-page (max-width: 1060px) {
  .bureau-workbench .bureau-rooms { grid-template-columns: 240px minmax(0, 1fr); }
  .bureau-workbench .bureau-rooms .bureau-room-inspector-toggle { display: inline-flex; }
  .bureau-room-inspector {
    position: absolute;
    z-index: 10;
    inset: 0 0 0 auto;
    width: min(320px, 100%);
    box-sizing: border-box;
    box-shadow: var(--dsw-shadow-lv3);
  }
  .bureau-room-inspector[data-bureau-room-inspector=false] { display: none; }
  .bureau-room-inspector-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 20px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
}
@container bureau-page (max-width: 680px) {
  .bureau-workbench .bureau-rooms { grid-template-columns: minmax(0, 1fr); }
  .bureau-room-sidebar, .bureau-room-inspector { border-inline-width: 0; }
  .bureau-rooms[data-bureau-room-thread=true] .bureau-room-sidebar,
  .bureau-rooms[data-bureau-room-thread=false] :is(.bureau-room-thread, .bureau-room-inspector) { display: none; }
  .bureau-workbench .bureau-rooms .bureau-room-back { display: inline-flex; }
  .bureau-workbench .bureau-rooms .bureau-room-approval-toggle { display: inline-flex; align-items: center; gap: 4px; }
  .bureau-workbench .bureau-rooms :is(.bureau-room-approval-toggle, button.bureau-room-person-status) { min-height: 44px; }
  .bureau-room-approval-toggle svg { color: var(--dsw-alias-state-warn-primary); }
  .bureau-room-thread-header { padding: 10px 12px 4px; }
  :is(.bureau-room-thread-meta, .bureau-room-readonly, .bureau-room-timeline, .bureau-room-warnings, .bureau-room-compose) { padding-inline: 12px; }
  .bureau-room-mentions { inset-inline: 12px; }
}
`
