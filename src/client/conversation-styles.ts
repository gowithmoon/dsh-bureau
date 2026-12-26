export const conversationStyles = `
.bureau-conversation-panel { max-width: 60rem; margin-inline: auto; padding: 20px 24px; }
.bureau-conversation-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
.bureau-conversation-actions { position: relative; display: flex; gap: inherit; max-width: 100%; margin-inline-start: auto; }
.bureau-conversation-actions > .bureau-button { flex: none; }
.bureau-conversation-toolbar h2 { margin: 0; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xs-13); overflow-wrap: anywhere; }
.bureau-conversation-list, .bureau-conversation-rooms { list-style: none; margin: 0; padding: 0; }
.bureau-conversation-list { display: grid; gap: 10px; }
.bureau-conversation-card { border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-1); }
.bureau-conversation-row, .bureau-conversation-room {
  padding: 8px; border: 0; border-radius: var(--dsw-radius-sm); color: var(--dsw-alias-label-primary);
  background: transparent; text-align: start; font: inherit; cursor: pointer;
}
.bureau-conversation-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; align-items: center; gap: 10px; width: calc(100% - 8px); margin: 4px; }
.bureau-conversation-row[aria-disabled] { opacity: .65; cursor: default; }
.bureau-conversation-row:not([aria-disabled]):hover, .bureau-conversation-room:hover, .bureau-conversation-workspace:hover { background: var(--dsw-alias-interactive-bg-hover); }
.bureau-conversation-panel :is(button, input):focus-visible { outline: 2px solid var(--dsw-alias-link); outline-offset: 1px; }
.bureau-conversation-avatar { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; color: var(--dsw-alias-state-business-primary); background: var(--dsw-alias-state-business-tertiary); }
.bureau-conversation-identity, .bureau-conversation-workspace span { display: grid; min-width: 0; gap: 3px; overflow-wrap: anywhere; }
.bureau-conversation-path, .bureau-conversation-workspace small { font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-secondary); }
.bureau-conversation-path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--ds-font-family-code); }
.bureau-conversation-row time { color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); }
.bureau-conversation-row > svg { color: var(--dsw-alias-label-secondary); }
.bureau-conversation-rooms {
  display: flex; flex-wrap: wrap; gap: 4px;
  padding: 0 12px 8px; padding-inline-start: 48px;
}
.bureau-conversation-rooms li { min-width: 0; max-width: 100%; }
.bureau-conversation-room { display: flex; align-items: center; gap: 6px; min-height: 28px; padding: 4px 8px; color: var(--dsw-alias-link); font: var(--dsw-font-xs-13); overflow-wrap: anywhere; }
.bureau-conversation-room svg { flex: none; }
.bureau-conversation-empty { display: grid; justify-items: center; padding: 48px 12px; color: var(--dsw-alias-label-secondary); text-align: center; }
.bureau-conversation-anchor { min-width: 0; }
.bureau-conversation-picker { max-width: 100%; }
.bureau-conversation-picker span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bureau-conversation-picker svg { flex: none; }
.bureau-conversation-popover {
  box-sizing: border-box; position: absolute; z-index: 2; inset-block-start: calc(100% + 6px); inset-inline-end: 0;
  width: min(22rem, calc(100cqi - 48px)); padding: 12px; background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); box-shadow: var(--dsw-shadow-lv3);
  color: var(--dsw-alias-label-primary); font: var(--dsw-font-xs-13);
}
.bureau-conversation-popover h3 { margin: 0 0 8px; font: inherit; font-weight: 650; }
.bureau-conversation-popover p { margin: 0; color: var(--dsw-alias-label-secondary); }
.bureau-conversation-workspaces { max-height: min(16rem, 45vh); overflow: auto; padding: 2px; }
.bureau-conversation-workspace { display: flex; align-items: center; gap: 8px; min-height: 36px; padding: 6px; border-radius: var(--dsw-radius-sm); cursor: pointer; }
.bureau-conversation-workspace:has(:checked) { background: var(--dsw-alias-interactive-bg-active); }
.bureau-conversation-workspace input { margin: 0 2px; flex: none; accent-color: var(--dsw-alias-button-primary-fill); }
@container bureau-page (max-width: 680px) {
  .bureau-conversation-panel { padding: 16px 12px; }
  .bureau-conversation-popover { width: min(22rem, calc(100cqi - 24px)); }
  .bureau-conversation-row { grid-template-columns: auto minmax(0, 1fr) auto; row-gap: 3px; }
  .bureau-conversation-row > svg { grid-area: 1 / 3 / 3 / 4; }
  .bureau-conversation-row time { grid-column: 2; }
  .bureau-conversation-rooms { padding-inline-start: 12px; }
}
`
