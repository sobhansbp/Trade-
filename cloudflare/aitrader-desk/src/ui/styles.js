// High-craft Persian RTL Fintech UI Styles (Obsidian Dark + Daylight Paper Themes)
export const STYLES_CSS = `@font-face{
  font-family:"Vazirmatn";
  src:url("/fonts/vazirmatn.woff2") format("woff2");
  font-weight:100 900;
  font-display:swap;
}
:root{
  --bg:#090d14;
  --bg-grad:radial-gradient(1200px 600px at 85% -10%, rgba(245,183,66,.08), transparent 60%), radial-gradient(900px 500px at 10% 100%, rgba(56,189,248,.06), transparent 60%);
  --surface:#101722;
  --surface-2:#161f2e;
  --surface-3:#1d283a;
  --fg:#e7edf6;
  --muted:#8f9db3;
  --line:#243145;
  --line-strong:#344662;
  --gold:#f5b742;
  --gold-bg:rgba(245,183,66,.12);
  --cyan:#38bdf8;
  --cyan-bg:rgba(56,189,248,.12);
  --buy:#10d68a;
  --buy-bg:rgba(16,214,138,.13);
  --sell:#ff5c6c;
  --sell-bg:rgba(255,92,108,.13);
  --warn:#f59e0b;
  --warn-bg:rgba(245,158,11,.13);
  --shadow:0 12px 34px rgba(0,0,0,.38);
  color-scheme:dark;
}
:root[data-theme="light"]{
  --bg:#f2f5fa;
  --bg-grad:radial-gradient(1000px 500px at 90% -10%, rgba(168,116,31,.07), transparent 60%);
  --surface:#ffffff;
  --surface-2:#f8fafd;
  --surface-3:#eef2f8;
  --fg:#111827;
  --muted:#5b677a;
  --line:#dce3ef;
  --line-strong:#bcc8dc;
  --gold:#b47818;
  --gold-bg:rgba(180,120,24,.10);
  --cyan:#0284c7;
  --cyan-bg:rgba(2,132,199,.10);
  --buy:#0d8f5c;
  --buy-bg:rgba(13,143,92,.11);
  --sell:#cc2e3c;
  --sell-bg:rgba(204,46,60,.11);
  --warn:#c26d06;
  --warn-bg:rgba(194,109,6,.10);
  --shadow:0 10px 28px rgba(17,24,39,.08);
  color-scheme:light;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;min-height:100vh;background:var(--bg);background-image:var(--bg-grad);color:var(--fg);font:13.5px/1.65 "Vazirmatn","Segoe UI",Tahoma,sans-serif;-webkit-font-smoothing:antialiased}
button,input,select,textarea{font:inherit;color:inherit}
a{color:var(--gold);text-decoration:none}a:hover{text-decoration:underline}
.num{font-family:ui-monospace,"SFMono-Regular","Cascadia Mono",Consolas,monospace;font-variant-numeric:tabular-nums;direction:ltr;unicode-bidi:isolate}
.ltr{direction:ltr;unicode-bidi:isolate}
.hidden{display:none!important}
.good{color:var(--buy)}.bad{color:var(--sell)}.gold{color:var(--gold)}.muted{color:var(--muted)}
.small{font-size:.81rem}.xs{font-size:.73rem}

/* Scrollbars */
::-webkit-scrollbar{width:7px;height:7px}
::-webkit-scrollbar-track{background:transparent}
::-webkit-scrollbar-thumb{background:var(--line-strong);border-radius:999px}

/* Auth Gate */
.auth-shell{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px}
.auth-card{width:100%;max-width:440px;background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:28px;box-shadow:var(--shadow);display:flex;flex-direction:column;gap:16px}
.brand-mark{display:flex;align-items:center;gap:12px}
.brand-logo{width:42px;height:42px;border-radius:12px;background:linear-gradient(135deg,var(--gold),#d97706);color:#0b0f17;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:1.15rem;box-shadow:0 4px 16px rgba(245,183,66,.28)}
.brand-title{font-size:1.18rem;font-weight:800;margin:0}
.brand-sub{font-size:.78rem;color:var(--muted);margin:0}

/* Top Navbar */
.topbar{position:sticky;top:0;z-index:40;background:rgba(16,23,34,.88);backdrop-filter:blur(12px);border-bottom:1px solid var(--line);padding:9px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
:root[data-theme="light"] .topbar{background:rgba(255,255,255,.9)}
.topbar-right,.topbar-left{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.nav-tabs{display:flex;gap:4px;background:var(--surface-2);border:1px solid var(--line);padding:3px;border-radius:11px;flex-wrap:wrap}
.nav-tab{border:0;background:transparent;color:var(--muted);padding:6px 12px;border-radius:8px;cursor:pointer;font-weight:600;font-size:.82rem;transition:.16s}
.nav-tab:hover{color:var(--fg)}
.nav-tab.active{background:var(--surface-3);color:var(--gold);box-shadow:inset 0 0 0 1px rgba(245,183,66,.25)}

/* Layout */
.app-body{max-width:1620px;margin:0 auto;padding:10px 14px 32px;display:flex;flex-direction:column;gap:10px}
.ws-grid{display:grid;grid-template-columns:250px minmax(0,1fr) 365px;gap:12px;align-items:start}
.ws-grid.ws-no-right{grid-template-columns:minmax(0,1fr) 365px}
.ws-grid.ws-no-left{grid-template-columns:250px minmax(0,1fr)}
.ws-grid.ws-wide{grid-template-columns:minmax(0,1fr)}
@media(max-width:1260px){.ws-grid{grid-template-columns:235px minmax(0,1fr)} .ws-grid.ws-no-right{grid-template-columns:minmax(0,1fr)} .ws-ai-col{grid-column:1/-1}}
@media(max-width:860px){.ws-grid,.ws-grid.ws-no-right,.ws-grid.ws-no-left{grid-template-columns:minmax(0,1fr)}}

/* System Mode & Automation Strip */
.sys-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:7px 12px}
.sys-dot{width:7px;height:7px;border-radius:50%;display:inline-block;background:var(--buy);box-shadow:0 0 8px var(--buy)}
.sys-dot.gold{background:var(--gold);box-shadow:0 0 8px var(--gold)}
.sys-dot.muted{background:var(--muted);box-shadow:none}
.sys-drawer{background:var(--surface-2);border:1px solid var(--line);border-radius:12px;padding:12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px}
.sys-tile{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:4px}

/* Accordions & Subtabs */
.acc-head{width:100%;background:transparent;border:0;padding:0;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:right}
.acc-head:hover .card-title{color:var(--gold)}
.subtabs{display:flex;gap:4px;background:var(--bg);border:1px solid var(--line);padding:3px;border-radius:9px}
.subtab{flex:1;border:0;background:transparent;color:var(--muted);padding:5px 8px;border-radius:7px;cursor:pointer;font-size:.77rem;font-weight:700;transition:.14s;white-space:nowrap}
.subtab.active{background:var(--surface-3);color:var(--gold)}
.cmd-item{background:var(--surface-2);border:1px solid var(--line);border-radius:9px;padding:7px 9px;display:flex;align-items:center;justify-content:space-between;gap:8px}
.cmd-item:hover{border-color:var(--gold)}

/* Cards & Controls */
.card{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:14px;box-shadow:0 4px 16px rgba(0,0,0,.14);display:flex;flex-direction:column;gap:10px}
.card-h{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.card-title{font-size:.94rem;font-weight:800;margin:0}
.field{display:flex;flex-direction:column;gap:4px}
.field label{font-size:.76rem;color:var(--muted);font-weight:600}
.inp,select.inp,textarea.inp{width:100%;background:var(--surface-2);border:1px solid var(--line);border-radius:9px;padding:8px 10px;outline:none;transition:border-color .15s}
.inp:focus{border-color:var(--gold)}
.row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.between{justify-content:space-between}
.grid-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.grid-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.grid-4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
@media(max-width:680px){.grid-3,.grid-4{grid-template-columns:repeat(2,minmax(0,1fr))}}

.btn{border:1px solid var(--line);background:var(--surface-2);color:var(--fg);border-radius:9px;padding:7px 12px;cursor:pointer;font-weight:600;font-size:.82rem;display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:.15s;white-space:nowrap}
.btn:hover:not(:disabled){border-color:var(--gold);color:var(--gold)}
.btn:disabled{opacity:.5;cursor:not-allowed}
.btn-primary{background:linear-gradient(135deg,var(--gold),#d97706);border-color:transparent;color:#0b0f17;font-weight:800}
.btn-primary:hover:not(:disabled){color:#0b0f17;filter:brightness(1.06)}
.btn-buy{background:var(--buy-bg);border-color:rgba(16,214,138,.4);color:var(--buy)}
.btn-sell{background:var(--sell-bg);border-color:rgba(255,92,108,.4);color:var(--sell)}
.btn-sm{padding:4px 9px;font-size:.76rem;border-radius:7px}

.pill{display:inline-flex;align-items:center;gap:5px;border-radius:999px;padding:2px 9px;font-size:.74rem;font-weight:700;background:var(--surface-3);color:var(--muted)}
.pill.buy{background:var(--buy-bg);color:var(--buy)}
.pill.sell{background:var(--sell-bg);color:var(--sell)}
.pill.gold{background:var(--gold-bg);color:var(--gold)}
.pill.cyan{background:var(--cyan-bg);color:var(--cyan)}
.pill.warn{background:var(--warn-bg);color:var(--warn)}

/* Sidebar Lists */
.list-col{display:flex;flex-direction:column;gap:6px;max-height:290px;overflow-y:auto;padding-inline-end:2px}
.item-btn{width:100%;text-align:right;background:var(--surface-2);border:1px solid var(--line);border-radius:10px;padding:8px 10px;cursor:pointer;display:flex;flex-direction:column;gap:3px;transition:.14s}
.item-btn:hover,.item-btn.active{border-color:var(--gold);background:var(--surface-3)}
.preset-badge{background:var(--gold-bg);color:var(--gold);font-size:.68rem;padding:1px 6px;border-radius:999px;font-weight:700}

/* Chart Area (TradingView / Exchange Workstation) */
.chart-card{position:relative;gap:8px}
.chart-card.is-fullscreen{position:fixed;inset:0;z-index:100;border-radius:0;padding:10px 12px;margin:0;width:100vw;height:100vh;background:var(--bg)}
.chart-card.is-fullscreen .chart-stage{height:calc(100vh - 96px);flex:1}
.chart-toolbar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-bottom:6px;border-bottom:1px solid var(--line)}
.tf-group{display:flex;gap:3px;background:var(--surface-2);padding:3px;border-radius:8px;border:1px solid var(--line)}
.tf-btn{border:0;background:transparent;color:var(--muted);padding:3px 9px;border-radius:6px;font-size:.78rem;font-weight:700;cursor:pointer}
.tf-btn.active{background:var(--gold);color:#0b0f17}
.chart-stage{display:flex;gap:6px;align-items:stretch;height:540px;min-height:360px}
@media(max-width:680px){.chart-stage{height:400px;flex-direction:column-reverse} .draw-rail{flex-direction:row!important;width:100%!important;overflow-x:auto}}
.draw-rail{width:42px;flex-shrink:0;background:var(--surface-2);border:1px solid var(--line);border-radius:11px;padding:4px;display:flex;flex-direction:column;align-items:center;gap:4px;overflow-y:auto}
.tool-btn{width:32px;height:32px;flex-shrink:0;border:1px solid transparent;background:transparent;color:var(--muted);border-radius:8px;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:.86rem;font-weight:700;transition:.12s;padding:0}
.tool-btn:hover{background:var(--surface-3);color:var(--fg)}
.tool-btn.active{background:var(--gold-bg);border-color:var(--gold);color:var(--gold)}
.tool-sep{width:24px;height:1px;background:var(--line);margin:2px 0;flex-shrink:0}
.chart-wrap{position:relative;flex:1;min-width:0;height:100%;background:var(--bg);border:1px solid var(--line);border-radius:12px;overflow:hidden;user-select:none;touch-action:none}
.chart-canvas{width:100%;height:100%;display:block;cursor:crosshair}
.chart-hud{position:absolute;top:8px;right:10px;left:82px;pointer-events:none;display:flex;flex-wrap:wrap;gap:8px;font-size:.75rem;background:rgba(9,13,20,.74);backdrop-filter:blur(6px);padding:4px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.06);line-height:1.45}
:root[data-theme="light"] .chart-hud{background:rgba(255,255,255,.88);border-color:rgba(0,0,0,.08)}
.chart-floating-ctrls{position:absolute;top:44px;left:82px;display:flex;gap:3px;z-index:5;background:rgba(16,23,34,.82);border:1px solid var(--line);padding:3px;border-radius:8px;backdrop-filter:blur(6px)}
:root[data-theme="light"] .chart-floating-ctrls{background:rgba(255,255,255,.9)}
.chart-popover{position:relative;display:inline-block}
.popover-panel{position:absolute;top:calc(100% + 6px);left:0;z-index:60;min-width:220px;background:var(--surface);border:1px solid var(--line-strong);border-radius:11px;padding:10px;box-shadow:var(--shadow);display:flex;flex-direction:column;gap:6px}
.note-modal{position:absolute;top:56px;right:14px;z-index:20;background:var(--surface);border:1px solid var(--gold);border-radius:10px;padding:8px;display:flex;gap:6px;align-items:center;box-shadow:var(--shadow)}

/* KPI Strip */
.kpi-strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px}
.kpi-box{background:var(--surface-2);border:1px solid var(--line);border-radius:10px;padding:9px 11px;display:flex;flex-direction:column;gap:2px}
.kpi-box span{font-size:.72rem;color:var(--muted)}
.kpi-box b{font-size:1.08rem;font-weight:800}

/* AI Co-builder Chat */
.chat-box{display:flex;flex-direction:column;gap:8px;height:360px;overflow-y:auto;background:var(--bg);border:1px solid var(--line);border-radius:11px;padding:10px}
.msg{max-width:92%;padding:9px 11px;border-radius:11px;font-size:.84rem;white-space:pre-wrap;line-height:1.6}
.msg.user{align-self:flex-start;background:var(--surface-3);border:1px solid var(--line-strong)}
.msg.assistant{align-self:flex-end;background:rgba(245,183,66,.08);border:1px solid rgba(245,183,66,.26)}
.quick-chips{display:flex;flex-wrap:wrap;gap:5px}
.chip-btn{border:1px solid var(--line);background:var(--surface-2);color:var(--muted);border-radius:999px;padding:3px 9px;font-size:.74rem;cursor:pointer}
.chip-btn:hover{border-color:var(--gold);color:var(--gold)}

/* Tables & Trade X-Ray */
.scroll-x{overflow-x:auto}
table.tbl{width:100%;border-collapse:collapse;font-size:.81rem}
table.tbl th,table.tbl td{padding:7px 8px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}
table.tbl th{color:var(--muted);font-size:.74rem;font-weight:700}
table.tbl tr.clickable{cursor:pointer;transition:background .12s}
table.tbl tr.clickable:hover{background:var(--surface-2)}
table.tbl tr.selected{background:var(--gold-bg)}

.xray-box{background:var(--surface-2);border:1px solid var(--line);border-radius:11px;padding:12px;display:flex;flex-direction:column;gap:8px}
.reason-tag{background:var(--surface-3);border:1px solid var(--line-strong);border-radius:7px;padding:4px 9px;font-size:.79rem}

.equity-mini{width:100%;height:140px;display:block;background:var(--bg);border:1px solid var(--line);border-radius:10px}

.toast{position:fixed;bottom:18px;left:18px;z-index:90;background:var(--surface);border:1px solid var(--gold);color:var(--fg);padding:10px 14px;border-radius:11px;box-shadow:var(--shadow);font-size:.84rem;max-width:360px}
.toast.err{border-color:var(--sell);color:var(--sell)}
.banner{background:var(--warn-bg);border:1px solid rgba(245,158,11,.35);color:var(--fg);border-radius:10px;padding:9px 12px;font-size:.82rem;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
`;
