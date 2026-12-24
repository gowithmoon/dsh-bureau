export const roomWorkbenchStyles = `
.bureau.bureau-rooms {
  position: relative;
  display: grid;
  grid-template-columns: 264px minmax(0, 1fr) 300px;
  height: 100%;
  min-height: 0;
  padding: 0;
}
.bureau-room-sidebar, .bureau-room-thread, .bureau-room-inspector {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.bureau-room-sidebar { border-inline-end: 1px solid var(--dsw-alias-border-l1); }
.bureau-room-filters {
  display: flex;
  flex: none;
  gap: 2px;
  margin: 12px;
  padding: 2px;
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-interactive-bg-hover);
}
.bureau-rooms .bureau-room-filters button {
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
.bureau-rooms .bureau-room-filters button[aria-pressed=true] {
  background: var(--dsw-alias-bg-layer-2);
  border-color: var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-primary);
  font-weight: 600;
}
.bureau-room-filters button span { color: var(--dsw-alias-label-secondary); }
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
.bureau-rooms :is(.bureau-room-row, .bureau-room-filters button, summary):focus-visible {
  outline: 2px solid var(--dsw-alias-link);
  outline-offset: -2px;
}
.bureau-room-row-top, .bureau-room-row-step { display: flex; min-width: 0; gap: 6px; align-items: baseline; }
.bureau-room-row-top strong { flex: 1; font-weight: 600; }
.bureau-room-row-step { align-items: center; }
.bureau-room-row :is(strong, .bureau-room-row-step span) { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bureau-room-row-top time, .bureau-room-row-step, .bureau-room-list-note {
  color: var(--dsw-alias-label-secondary);
  font: var(--dsw-font-xxs-12);
}
.bureau-room-sidebar :is(.bureau-inline-status:not(:empty), .bureau-room-list-note) { margin: 4px 16px 12px; overflow-wrap: anywhere; }
.bureau-room-thread { overflow: hidden; }
.bureau-room-thread-header { display: flex; flex: none; align-items: center; gap: 8px; padding: 14px 24px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.bureau-room-thread-header h2, .bureau-room-inspector-header h2 { min-width: 0; margin: 0; font-size: 17px; font-weight: 650; overflow-wrap: anywhere; }
.bureau-room-thread-body { flex: 1; overflow: auto; padding: 14px 24px 20px; overflow-wrap: anywhere; }
.bureau-rooms .bureau-room-inspector-toggle { margin-inline-start: auto; flex: none; }
.bureau-workbench .bureau-rooms :is(.bureau-room-back, .bureau-room-inspector-toggle), .bureau-room-inspector-header { display: none; }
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
.bureau-room-progress summary .bureau-room-progress-count { margin-inline-start: auto; }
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
.bureau-room-facts { display: grid; gap: 4px; margin: 0; font: var(--dsw-font-xs-13); }
.bureau-room-facts dt { color: var(--dsw-alias-label-secondary); }
.bureau-room-facts dd { margin: 0; }
.bureau-room-facts dd + dt { margin-block-start: 6px; }
.bureau-room-workspace { font-family: var(--dsw-font-mono); }
.bureau-room-inspector-end { margin-block-start: auto; }
.bureau-workbench .bureau-rooms .bureau-room-archive { border-color: transparent; background: none; }
.bureau-workbench .bureau-rooms :is(.bureau-room-archive, .bureau-room-danger) { color: var(--dsw-alias-state-error-primary); }
.bureau-workbench .bureau-rooms :is(.bureau-room-archive, .bureau-room-danger):hover { background: var(--dsw-alias-interactive-bg-hover-danger); }
.bureau-room-archive-confirm { padding: 10px; border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-interactive-bg-hover-danger); }
.bureau-room-archive-confirm p { margin: 0 0 8px; font: var(--dsw-font-xs-13); }
.bureau-room-archive-confirm div { display: flex; flex-wrap: wrap; gap: 6px; }

@container bureau-page (max-width: 1060px) {
  .bureau.bureau-rooms { grid-template-columns: 240px minmax(0, 1fr); }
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
  .bureau.bureau-rooms { grid-template-columns: minmax(0, 1fr); }
  .bureau-room-sidebar, .bureau-room-inspector { border-inline-width: 0; }
  .bureau-rooms[data-bureau-room-thread=true] .bureau-room-sidebar,
  .bureau-rooms[data-bureau-room-thread=false] :is(.bureau-room-thread, .bureau-room-inspector) { display: none; }
  .bureau-workbench .bureau-rooms .bureau-room-back { display: inline-flex; }
  .bureau-room-thread-header { padding: 10px 12px; }
  .bureau-room-thread-body { padding: 12px; }
}
`
