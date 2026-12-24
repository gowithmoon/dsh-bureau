export const directoryStyles = `
.bureau-overlay {
  box-sizing: border-box;
  padding: 0;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  box-shadow: var(--dsw-shadow-lv3);
  font: inherit;
}
.bureau-overlay[open] { display: flex; flex-direction: column; }
.bureau-overlay::backdrop { background: var(--dsw-alias-bg-mask-1); }
.bureau-overlay-drawer {
  inset: 0 0 0 auto;
  margin: 0;
  width: min(460px, 100%);
  max-width: 100%;
  height: 100%;
  max-height: 100%;
  border-width: 0 0 0 1px;
}
.bureau-overlay-dialog {
  width: min(420px, calc(100% - 24px));
  max-height: calc(100% - 24px);
  border-radius: var(--dsw-radius-lg);
}
.bureau-overlay-header {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  padding: 12px 16px 12px 20px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.bureau-overlay-header h2 { flex: 1; margin: 0; font-size: var(--dsw-font-base-16-font-size); font-weight: 650; overflow-wrap: anywhere; }
.bureau-workbench .bureau-overlay-close,
.bureau-workbench .bureau-more-trigger { width: 32px; padding: 0; border-color: transparent; background: none; }
.bureau-overlay-body { min-height: 0; overflow: auto; padding: 16px 20px 20px; }
.bureau-overlay-body > :first-child { margin-top: 0; }
.bureau-overlay-footer {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 20px;
  border-top: 1px solid var(--dsw-alias-border-l1);
}
.bureau-workbench .bureau-button-danger { color: var(--dsw-alias-state-error-primary); }
.bureau-workbench .bureau-button-danger:hover { background: var(--dsw-alias-interactive-bg-hover-danger); }
.bureau-control-note { color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); }
.bureau-more { position: relative; display: inline-flex; }
.bureau-more-menu {
  position: absolute;
  z-index: 2;
  top: calc(100% + 4px);
  inset-inline-end: 0;
  min-width: max(100%, 120px);
  padding: 4px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: var(--dsw-shadow-lv3);
}
.bureau-more-menu-above { top: auto; bottom: calc(100% + 4px); }
.bureau-workbench .bureau-more-menu button {
  display: block;
  width: 100%;
  padding: 6px 10px;
  border: 0;
  border-radius: var(--dsw-radius-xs);
  background: none;
  color: var(--dsw-alias-label-primary);
  text-align: start;
  white-space: nowrap;
  font: var(--dsw-font-xs-13);
  cursor: pointer;
}
.bureau-workbench .bureau-more-menu button:is(:hover, :focus) { background: var(--dsw-alias-interactive-bg-hover); }
.bureau-workbench .bureau-more-menu .bureau-more-danger { color: var(--dsw-alias-state-error-primary); }
.bureau-workbench .bureau-more-menu .bureau-more-danger:is(:hover, :focus) { background: var(--dsw-alias-interactive-bg-hover-danger); }
.bureau-workbench .bureau-toggle-switch {
  box-sizing: border-box;
  position: relative;
  flex: none;
  width: 30px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 9px;
  background: var(--dsw-alias-state-idle-primary);
  vertical-align: middle;
  cursor: pointer;
}
.bureau-workbench .bureau-toggle-switch span {
  position: absolute;
  top: 2px;
  inset-inline-start: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--dsw-alias-switch-thumb);
}
.bureau-workbench .bureau-toggle-switch[aria-checked=true] { background: var(--dsw-alias-button-primary-fill); }
.bureau-workbench .bureau-toggle-switch[aria-checked=true] span { inset-inline-start: 14px; }
.bureau-workbench .bureau-toggle-switch[aria-disabled=true] { cursor: default; }
.bureau-tags { min-width: 0; margin: 0; padding: 0; border: 0; }
.bureau-tags legend { padding: 0; font-weight: 550; }
.bureau-tags > .bureau-control-note { display: block; margin-top: 4px; }
.bureau-tag-list { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.bureau-tag {
  position: relative;
  max-width: 100%;
  padding: 4px 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font: var(--dsw-font-xs-13);
  overflow-wrap: anywhere;
  cursor: pointer;
}
.bureau-tag input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.bureau-tag:has(:checked) { border-color: var(--dsw-alias-border-selected); background: var(--dsw-alias-interactive-bg-active); color: var(--dsw-alias-label-primary); }
.bureau-tag[data-unavailable] { border-style: dashed; }
.bureau-tag:has(:disabled) { opacity: .65; cursor: default; }
.bureau-tag small { color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); }
.bureau-workbench :is(.bureau-toggle-switch:focus-visible, .bureau-tag:has(:focus-visible)) { outline: 2px solid var(--dsw-alias-link); outline-offset: 2px; }

.bureau-employees { padding: 16px 24px 32px; }
.bureau-employees-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-block-end: 12px; }
.bureau-employees-summary { flex: 1; margin: 0; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xs-13); }
.bureau-employees-table { width: 100%; border-collapse: collapse; font: var(--dsw-font-xs-13); }
.bureau-employees-table thead th {
  padding: 8px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-tertiary);
  font: var(--dsw-font-xxs-12);
  text-align: start;
}
.bureau-employees-table thead .bureau-employee-action-heading { text-align: end; }
.bureau-employees-table :is(td, .bureau-employee-name-cell) {
  padding: 8px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  vertical-align: middle;
  text-align: start;
  font-weight: normal;
}
.bureau-employee-group th { padding: 7px 12px; background: var(--dsw-alias-bg-layer-1); text-align: start; font-weight: 600; }
.bureau-employee-group-label { display: flex; align-items: center; gap: 8px; }
.bureau-employee-swatch { width: 8px; height: 8px; border-radius: 50%; background: var(--bureau-employee-color, var(--dsw-alias-label-caption)); }
.bureau-workbench .bureau-employee-name {
  justify-content: flex-start;
  max-width: 100%;
  min-width: 0;
  gap: 9px;
  padding: 0 4px 0 0;
  border-color: transparent;
  background: none;
  text-align: start;
  overflow-wrap: anywhere;
}
.bureau-employee-name strong, .bureau-employee-name small { display: block; }
.bureau-employee-avatar {
  display: grid;
  flex: none;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--bureau-employee-color, var(--dsw-alias-label-caption)) 18%, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-label-primary);
  font-weight: 650;
}
.bureau-employee-row[data-disabled] :is(.bureau-employee-name, .bureau-employee-extra, .bureau-employee-status, .bureau-employee-direct, .bureau-more-trigger) { opacity: .62; }
.bureau-employee-extra { color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.bureau-employee-status, .bureau-employee-actions { display: flex; align-items: center; gap: 8px; }
.bureau-employee-actions { justify-content: flex-end; white-space: nowrap; }
.bureau-workbench .bureau-employee-direct { padding: 4px 8px; }
.bureau-employee-direct-pending { white-space: normal; text-align: end; }
.bureau-employee-form { display: flex; flex: 1; flex-direction: column; min-height: 0; }
.bureau-overlay-drawer .bureau-employee-form .bureau-overlay-body { flex: 1; }
.bureau-employee-fields { display: grid; min-width: 0; gap: 14px; margin: 0; padding: 0; border: 0; font: var(--dsw-font-xs-13); }
.bureau-employee-field { display: grid; gap: 4px; min-width: 0; }
.bureau-employee-field textarea { resize: vertical; }
.bureau-employee-error { margin: 0; color: var(--dsw-alias-state-error-primary); font: var(--dsw-font-xs-13); }
.bureau-employees .bureau-employee-error { margin-block: 8px; }
.bureau-employees-empty { margin: 12px 0 0; padding: 30px 12px; text-align: center; color: var(--dsw-alias-label-secondary); }
.bureau-workspace-options { display: grid; min-width: 0; gap: 6px; margin: 0; padding: 0; border: 0; }
.bureau-workspace-options legend { margin-block-end: 8px; padding: 0; }
.bureau-workspace-option {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 2px 8px;
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  overflow-wrap: anywhere;
}
.bureau-workspace-option:has(:checked) { border-color: var(--dsw-alias-border-selected); }
.bureau-workspace-option input { margin: 0; accent-color: var(--dsw-alias-button-primary-fill); }
.bureau-workspace-option:has(:focus-visible) { outline: 2px solid var(--dsw-alias-link); outline-offset: 2px; }
.bureau-workspace-option small { grid-column: 2; }
.bureau-task-sessions { margin-block: 16px; padding-block: 12px; border-block: 1px solid var(--dsw-alias-border-l2); font: var(--dsw-font-xs-13); }
.bureau-task-sessions h3 { margin: 0 0 6px; font: inherit; font-weight: 650; }
.bureau-task-sessions :is(ul, p) { margin: 0; }
.bureau-task-sessions ul { list-style: none; padding: 0; }
.bureau-task-session { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding-block: 8px; }
.bureau-task-session + .bureau-task-session { border-block-start: 1px solid var(--dsw-alias-border-l2); }
.bureau-task-session-info { display: flex; flex: 1 1 140px; flex-wrap: wrap; align-items: baseline; gap: 4px 6px; min-width: 0; overflow-wrap: anywhere; }
.bureau-task-session-step { display: flex; flex: 1 1 100%; min-width: 0; align-items: baseline; gap: 4px; }
.bureau-task-session-step svg { align-self: center; }
.bureau-task-session-label { color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); }
.bureau-task-session-action { margin-inline-start: auto; }
.bureau-task-session-feedback { flex-basis: 100%; }
@container bureau-page (max-width: 680px) {
  .bureau-employees { padding-inline: 12px; }
  .bureau-employees-table :is(td, th, .bureau-employee-name-cell) { padding-inline: 6px; }
  .bureau-employees-table .bureau-employee-extra,
  .bureau-employee-status .bureau-control-note { display: none; }
  .bureau-employee-actions { gap: 2px; }
}

.bureau-departments { padding: 16px 24px 32px; }
.bureau-departments-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-block-end: 12px; }
.bureau-departments-summary { flex: 1; margin: 0; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xs-13); }
.bureau-departments-table { width: 100%; border-collapse: collapse; font: var(--dsw-font-xs-13); }
.bureau-departments-table th, .bureau-departments-table td { padding: 8px 12px; text-align: start; }
.bureau-departments-table thead th { border-bottom: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-tertiary); font: var(--dsw-font-xxs-12); }
.bureau-departments-table thead .bureau-department-action-heading { text-align: end; }
.bureau-departments-table tbody :is(td, th) { border-bottom: 1px solid var(--dsw-alias-border-l1); vertical-align: middle; font-weight: normal; }
.bureau-department-identity { display: flex; gap: 8px; align-items: center; overflow-wrap: anywhere; }
.bureau-department-identity small { display: block; }
.bureau-department-swatch {
  display: inline-grid;
  flex: none;
  place-items: center;
  width: 12px;
  height: 12px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 50%;
  background: var(--bureau-department-color, var(--dsw-alias-bg-layer-1));
}
.bureau-department-swatch[data-empty]::after {
  content: "";
  width: 1px;
  height: 75%;
  background: var(--dsw-alias-label-tertiary);
  transform: rotate(45deg);
}
.bureau-department-source { color: var(--dsw-alias-label-secondary); }
.bureau-department-count { font-variant-numeric: tabular-nums; }
.bureau-department-actions { display: flex; justify-content: flex-end; align-items: center; gap: 8px; white-space: nowrap; }
.bureau-workbench .bureau-department-edit { padding: 4px 8px; }
.bureau-departments-empty { margin: 12px 0 0; padding: 30px 12px; text-align: center; color: var(--dsw-alias-label-secondary); }
.bureau-department-form { display: flex; flex: 1; flex-direction: column; min-height: 0; }
.bureau-department-form .bureau-overlay-body, .bureau-department-step { flex: 1; }
.bureau-department-fields, .bureau-department-step { display: grid; align-content: start; gap: 14px; font: var(--dsw-font-xs-13); }
.bureau-department-fields, .bureau-department-colors { min-width: 0; margin: 0; padding: 0; border: 0; }
.bureau-department-colors legend { padding: 0; font-weight: 550; }
.bureau-department-field { display: grid; min-width: 0; gap: 4px; }
.bureau-department-field textarea { resize: vertical; }
.bureau-department-order { width: 104px; }
.bureau-department-palette { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.bureau-department-color-option { position: relative; display: grid; place-items: center; width: 32px; height: 32px; cursor: pointer; }
.bureau-department-color-option input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.bureau-department-color-option .bureau-department-swatch { width: 22px; height: 22px; }
.bureau-department-color-option :checked + .bureau-department-swatch { outline: 2px solid var(--dsw-alias-label-primary); outline-offset: 2px; }
.bureau-department-color-option:has(:focus-visible) { outline: 2px solid var(--dsw-alias-link); border-radius: var(--dsw-radius-xs); }
.bureau-department-step p, .bureau-department-recipients { margin: 0; }
.bureau-department-recipients { padding-inline-start: 24px; overflow-wrap: anywhere; }
.bureau-department-recipients li + li { margin-top: 6px; }
.bureau-department-error { margin: 0; color: var(--dsw-alias-state-error-primary); font: var(--dsw-font-xs-13); }
.bureau-departments > .bureau-department-error { margin-block: 8px; }
@container bureau-page (max-width: 680px) {
  .bureau-departments { padding-inline: 12px; }
  .bureau-departments-summary { flex-basis: 100%; }
  .bureau-departments-table :is(td, th) { padding-inline: 6px; }
  .bureau-departments-table .bureau-department-count { display: none; }
  .bureau-department-actions { gap: 2px; }
}
`
