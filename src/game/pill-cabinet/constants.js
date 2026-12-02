// ---------------------------------------------------------------------------
// Pill Cabinet (จัดตู้ยา) — ported from prototypes/vsp_v2_01.html
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Theme colours (shared by the start menu, game-over panel and gameplay)
// ---------------------------------------------------------------------------
const PanelColors = Object.freeze({
    panelBorderColor: '#D9692F',
    panelHeaderColor: '#FF8A50',
    primaryFontColor: '#7A3E1D',
    secondaryFontColor: '#E0612A',
});

// ---------------------------------------------------------------------------
// Start Menu Panel Settings
// ---------------------------------------------------------------------------
export const StartMenuSetting = Object.freeze({
    title: 'จัดตู้ยา',
    description: 'เกมจัดตู้ยาสุดหรรษา กะระยะด้วยสายตา',
    instructions: 'ลากยามาวางบนชั้นให้เต็มพอดีทุกชั้น ห้ามวางล้นตู้! มียาบางชิ้นที่ไม่ต้องใช้ ถ้าวางล้น 3 ครั้งติดกันจะเฉลยคำตอบ แข่งกับเวลา 3 นาที',
    /** No cover art yet — drop a file in public/assets/common/cover/ and point this at it. */
    coverImage: null,
    titleFontSize: '80px',
    /** Default level shown when none is stored in session (1 = easy, 2 = medium, 3 = hard) */
    defaultLevel: 1,
    /** Callback-style template for the level detail string; receives `level` at render time */
    levelDetailTemplate: (level) => {
        const cfg = LevelConfig[level] ?? LevelConfig[1];
        return `${cfg.label} / +${cfg.score} คะแนนต่อข้อ`;
    },
    ...PanelColors,
});

// ---------------------------------------------------------------------------
// Game Over Panel Settings
// ---------------------------------------------------------------------------
export const GameOverSetting = Object.freeze({
    ...PanelColors,
    /** No result art yet — drop a file in public/assets/common/result/ and point this at it. */
    resultImage: null,
});

// ---------------------------------------------------------------------------
// Gameplay rules (values from the prototype)
// ---------------------------------------------------------------------------
export const Config = Object.freeze({
    /** Total play time. The clock pauses while a solved round or a revealed answer is shown. */
    TimeLimitSeconds: 180,
    /** Units of space on one shelf. Every item is 1–6 units wide. */
    ShelfCapacity: 10,
    /** Item sizes drawn when building a shelf (and for decoys): min..max units, inclusive. */
    ItemSizeMin: 3,
    ItemSizeMax: 6,
    /** Misfit drops in a row (overflowing a shelf) before the answer is revealed. */
    MaxConsecutiveMistakes: 3,
    /** Delay between the third misfit and the reveal (ms) — lets the shelf shake finish. */
    RevealDelayMs: 350,
    /** Pause after a solved round before the next one starts (ms). */
    NextRoundDelayMs: 2000,
    /** How long a misfit warning stays in the status panel (ms). */
    WrongFeedbackMs: 900,
});

/**
 * Per-level settings.
 * - shelves: shelves in the cabinet (each must be filled exactly)
 * - decoys:  extra items that belong nowhere (prototype: shelves + 1)
 * - score:   points for a solved round
 */
export const LevelConfig = Object.freeze({
    1: Object.freeze({ key: 'easy', label: 'ชั้นเดียว', shelves: 1, decoys: 2, score: 5 }),
    2: Object.freeze({ key: 'medium', label: 'สองชั้น', shelves: 2, decoys: 3, score: 10 }),
    3: Object.freeze({ key: 'hard', label: 'สามชั้น', shelves: 3, decoys: 4, score: 15 }),
});

// ---------------------------------------------------------------------------
// Text shown during play
// ---------------------------------------------------------------------------
export const GameplayText = Object.freeze({
    instruction: '✨ ลากและวางยาให้พอดีบนชั้น ✨',
    misfit: (count, max) => `❌ ล้นชั้นแล้ว ใส่ไม่พอดี! (${count}/${max})`,
    complete: '🎉 สำเร็จ! เยี่ยมมาก!',
    reveal: '👀 คำตอบที่ถูกต้องคือ',
    timeUp: '⏰ หมดเวลา!',
    nextButton: 'ข้อต่อไป ➡',
    misfitPopup: 'ล้น!',
});

// ---------------------------------------------------------------------------
// Gameplay colours (Phaser 0xRRGGBB unless noted)
// ---------------------------------------------------------------------------
export const Colors = Object.freeze({
    backgroundTop: 0xFFF9E6,
    backgroundBottom: 0xFDEBD3,
    paper: 0xFFFFFF,
    paperStroke: 0xFFE0B2,
    paperShadow: 0xF3D3A6,
    text: '#6D4C41',
    itemText: '#222222',
    statusIdle: 0xFFFFFF,
    statusIdleStroke: 0xFFB74D,
    statusIdleText: '#F57C00',
    statusWrong: 0xFFCDD2,
    statusComplete: 0xC8F0DE,
    statusReveal: 0xFFE0B2,
    cabinet: 0xA1887F,
    cabinetBorder: 0x795548,
    shelf: 0xEFEBE9,
    shelfLip: 0x8D6E63,
    shelfError: 0xFFCDD2,
    shelfErrorLip: 0xEF5350,
    shelfHover: 0xE3F4E1,
    shelfFull: 0xDDF3DC,
    inventory: 0xF5F5F5,
    inventoryBorder: 0xE0E0E0,
    itemOutline: 0x000000,
    // Same look as the start panel's "เริ่มเล่นเกม" button (.result-btn-home--start in style.css)
    actionButton: Object.freeze({
        gradientTop: '#7DD74C',
        gradientBottom: '#4A9D1D',
        innerShadow: '#42861D',
        border: '#FFFFFF',
        dropShadow: 'rgba(0, 0, 0, 0.15)',
        text: '#FFFFFF',
    }),
    scorePopup: '#20c66b',
    wrongPopup: '#e53935',
});

// ---------------------------------------------------------------------------
// Medicines (straight from the prototype). `type` picks the package shape.
// ---------------------------------------------------------------------------
export const PackageType = Object.freeze({
    BLISTER: 'blister', // แผงยา — raised dots
    BOTTLE: 'bottle', // ขวดยา — white rounded cap
    JAR: 'jar', // ตลับ/กระปุก — thick darker lid
    TUBE: 'tube', // หลอดยา — crimped top, white cap at the bottom
    INHALER: 'inhaler', // ยาดม — capsule-like with a white cap
    SACHET: 'sachet', // ซองยา — dashed edge
});

export const PillTemplates = Object.freeze([
    { id: 'antihistamine', icon: '🤧', name: 'ยาแก้แพ้', color: 0xFFB74D, type: PackageType.SACHET },
    { id: 'paracetamol', icon: '💊', name: 'แผงพารา', color: 0x81C784, type: PackageType.BLISTER },
    { id: 'vitamin-c', icon: '🍊', name: 'วิตามินซี', color: 0xF48FB1, type: PackageType.BOTTLE },
    { id: 'inhaler', icon: '💨', name: 'ยาดม', color: 0x64B5F6, type: PackageType.INHALER },
    { id: 'balm', icon: '🍯', name: 'ยาหม่อง', color: 0xBCAAA4, type: PackageType.JAR },
    { id: 'saline', icon: '💧', name: 'น้ำเกลือ', color: 0x4DD0E1, type: PackageType.BOTTLE },
    { id: 'lozenge', icon: '🍬', name: 'ยาอม', color: 0xCE93D8, type: PackageType.BLISTER },
    { id: 'ointment', icon: '🩹', name: 'ยาทาแผล', color: 0xDCE775, type: PackageType.TUBE },
]);
