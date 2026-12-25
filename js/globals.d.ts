// Types for the globals that scoring.js and storage.js use but other classic <script> files define
// (this app has no modules). Declared loosely on purpose: the point of `tsc` here is catching
// mistakes inside those two files, not typing the whole app. Dev-time only; never loaded by the page.
declare let gameState: any;
declare const FIELD_MAX: any;
declare const MAX_PRIZES: any;
declare const APP_VERSION: string;
declare const SAMPLE_GAME_JSON: any;
declare function appAlert(msg: string, opts?: any): Promise<any>;
declare function appConfirm(msg: string, opts?: any): Promise<boolean>;
declare function renderAll(...a: any[]): void;
declare function loadPrefs(...a: any[]): any;
declare function savePrefs(...a: any[]): any;
declare function applyPrefs(...a: any[]): any;
declare function closeSettingsPanel(...a: any[]): void;
declare function showToast(msg: string, ms?: number): void;
declare function setQtDurationSec(...a: any[]): any;
declare function sanitizeFile(...a: any[]): any;
declare function resetBoardUi(...a: any[]): any;
declare function markFinish(...a: any[]): any;
declare function hasBoardData(...a: any[]): any;
declare function exportFn(...a: any[]): any;
declare function esc(s: any): string;
declare function announce(msg: string): void;
declare let beerRoundToasted: any;
declare function dl(blob: Blob, name: string): void;
declare const Tutorial: any; // js/tutorial.js, loaded on first use
