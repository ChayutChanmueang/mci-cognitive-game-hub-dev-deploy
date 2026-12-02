// ---------------------------------------------------------------------------
// Missing Item (อะไรหายไป) — ported from prototypes/mem_v2_01.html
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Theme colours (shared by the start menu, game-over panel and gameplay)
// ---------------------------------------------------------------------------
const PanelColors = Object.freeze({
    panelBorderColor: '#E07B62',
    panelHeaderColor: '#FF9E85',
    primaryFontColor: '#8A4535',
    secondaryFontColor: '#D46A50',
});

// ---------------------------------------------------------------------------
// Start Menu Panel Settings
// ---------------------------------------------------------------------------
export const StartMenuSetting = Object.freeze({
    title: 'อะไรหายไป',
    description: 'เกมจำสิ่งของในภาชนะ แล้วหยิบกลับใส่ให้ครบ',
    instructions: 'จำสิ่งของในภาชนะให้แม่นยำ แล้วกด "พร้อมแล้ว" เมื่อภาชนะเปิดอีกครั้ง ให้ลากของที่เคยอยู่ข้างในใส่กลับเข้าไปให้ครบทุกชิ้น',
    /** No cover art yet — drop a file in public/assets/common/cover/ and point this at it. */
    coverImage: null,
    titleFontSize: '80px',
    /** Default level shown when none is stored in session (1 = easy, 2 = medium, 3 = hard) */
    defaultLevel: 1,
    /** Callback-style template for the level detail string; receives `level` at render time */
    levelDetailTemplate: (level) => {
        const cfg = LevelConfig[level] ?? LevelConfig[1];
        return `จำ ${cfg.itemCount} ชิ้น / ตัวเลือก ${cfg.traySize} ชิ้น`;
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
// Gameplay rules
// ---------------------------------------------------------------------------
export const Config = Object.freeze({
    /** Total play time. The clock only runs while the player is putting items back. */
    TimeLimitSeconds: 180,
    /** Points for each correct item (wrong guesses cost nothing). */
    ScorePerItem: 5,
    /** Wrong guesses allowed in one round before the answer is revealed. */
    MaxWrongGuesses: 3,
    /** How long the "closing the container" step lasts between memorise and guess (ms). */
    CloseContainerMs: 1000,
    /** Pause after a round is completed before the next one starts (ms). */
    NextRoundDelayMs: 2000,
    /** How long a wrong item stays red and the warning stays up (ms). */
    WrongFeedbackMs: 800,
});

/**
 * Per-level layout and difficulty.
 * - itemCount:     items to memorise (all of them go missing)
 * - traySize:      items offered in the tray (itemCount correct + the rest decoys)
 * - basketColumns: columns of the container grid
 * - trayColumns:   columns of the tray grid
 * - trayItemSize:  max tray card size in game pixels
 */
export const LevelConfig = Object.freeze({
    1: Object.freeze({ key: 'easy', itemCount: 3, traySize: 6, basketColumns: 3, trayColumns: 3, trayItemSize: 240 }),
    2: Object.freeze({ key: 'medium', itemCount: 5, traySize: 9, basketColumns: 3, trayColumns: 3, trayItemSize: 210 }),
    3: Object.freeze({ key: 'hard', itemCount: 7, traySize: 12, basketColumns: 4, trayColumns: 4, trayItemSize: 205 }),
});

// ---------------------------------------------------------------------------
// Text shown during play
// ---------------------------------------------------------------------------
export const GameplayText = Object.freeze({
    memorize: '👀 จำสิ่งของให้แม่นยำ!',
    guess: '❓ ลากของทั้งหมดใส่กลับเข้าไป!',
    guessHint: '👇 ลากของใส่กลับเข้าไป 👇',
    wrong: (count, max) => `❌ ชิ้นนี้ไม่ได้อยู่ในนี้นะ (ผิด ${count}/${max})`,
    complete: '🎉 ครบถ้วน เก่งมาก!',
    reveal: '👀 เฉลยตามนี้เลยจ้า!',
    timeUp: '⏰ หมดเวลา!',
    readyButton: '✅ พร้อมแล้ว!',
    nextButton: 'ข้อต่อไป ➡',
    emptySlot: 'ลากวางนี่',
    wrongPopup: 'ไม่ใช่!',
});

// ---------------------------------------------------------------------------
// Gameplay colours (Phaser 0xRRGGBB unless noted)
// ---------------------------------------------------------------------------
export const Colors = Object.freeze({
    backgroundTop: 0xFFF3EA,
    backgroundBottom: 0xFFD9C9,
    paper: 0xFFFFFF,
    paperStroke: 0xE2D8C8,
    paperShadow: 0xE2D8C8,
    text: '#4A4A4A',
    subText: '#5F5F5F',
    statusMemorize: 0xFFE7C4,
    statusGuess: 0xFFFFFF,
    statusWrong: 0xFFC8B8,
    statusComplete: 0xC8F0DE,
    statusReveal: 0xFFD6A5,
    slotFill: 0xF0F9FF,
    slotStroke: 0xA4DAF5,
    slotText: '#7CC3E8',
    slotHoverFill: 0xA8E6CF,
    slotHoverStroke: 0x2E8B57,
    revealRing: 0x5CCB9A,
    trayFill: 0xFFFFFF,
    trayItemUsed: 0xEEEEEE,
    trayItemWrong: 0xFFD5D5,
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
// Containers and their contents (straight from the prototype)
// ---------------------------------------------------------------------------
export const Categories = Object.freeze([
    {
        id: 'market-basket', name: 'ตะกร้าจ่ายตลาด', icon: '🧺', actionText: 'คลุมผ้าปิดตะกร้า...',
        items: [
            { id: 101, name: 'แอปเปิ้ล', icon: '🍎' }, { id: 102, name: 'กล้วย', icon: '🍌' },
            { id: 103, name: 'ส้ม', icon: '🍊' }, { id: 104, name: 'แตงโม', icon: '🍉' },
            { id: 105, name: 'องุ่น', icon: '🍇' }, { id: 106, name: 'แครอท', icon: '🥕' },
            { id: 107, name: 'บรอกโคลี', icon: '🥦' }, { id: 108, name: 'ขนมปัง', icon: '🍞' },
            { id: 109, name: 'นมสด', icon: '🥛' }, { id: 110, name: 'ไข่ไก่', icon: '🥚' },
            { id: 111, name: 'ปลา', icon: '🐟' }, { id: 112, name: 'เนื้อหมู', icon: '🥩' },
            { id: 113, name: 'มะเขือเทศ', icon: '🍅' }, { id: 114, name: 'ข้าวโพด', icon: '🌽' },
            { id: 115, name: 'พริก', icon: '🌶️' },
        ],
    },
    {
        id: 'grandma-bag', name: 'กระเป๋าคุณยาย', icon: '👜', actionText: 'รูดซิปปิดกระเป๋า...',
        items: [
            { id: 201, name: 'แว่นตา', icon: '👓' }, { id: 202, name: 'หวี', icon: '🪮' },
            { id: 203, name: 'กุญแจ', icon: '🗝️' }, { id: 204, name: 'กระเป๋าตังค์', icon: '👛' },
            { id: 205, name: 'มือถือ', icon: '📱' }, { id: 206, name: 'ร่มพับ', icon: '🌂' },
            { id: 207, name: 'ลูกอม', icon: '🍬' }, { id: 208, name: 'ทิชชู่', icon: '🧻' },
            { id: 209, name: 'ลิปสติก', icon: '💄' }, { id: 210, name: 'พัด', icon: '🪭' },
            { id: 211, name: 'สมุดพก', icon: '📓' }, { id: 212, name: 'ปากกา', icon: '🖊️' },
            { id: 213, name: 'กระจกเงา', icon: '🪞' }, { id: 214, name: 'ยางมัดผม', icon: '🎀' },
            { id: 215, name: 'รูปถ่าย', icon: '🖼️' },
        ],
    },
    {
        id: 'medicine-box', name: 'กล่องยา', icon: '💊', actionText: 'ปิดฝากล่องยา...',
        items: [
            { id: 301, name: 'ยาหม่อง', icon: '🍯' }, { id: 302, name: 'ยาดม', icon: '🩹' },
            { id: 303, name: 'พาราฯ', icon: '💊' }, { id: 304, name: 'พลาสเตอร์', icon: '🩹' },
            { id: 305, name: 'สำลี', icon: '☁️' }, { id: 306, name: 'แอลกอฮอล์', icon: '🧴' },
            { id: 307, name: 'ยาน้ำ', icon: '🍾' }, { id: 308, name: 'ปรอทวัดไข้', icon: '🌡️' },
            { id: 309, name: 'กรรไกร', icon: '✂️' }, { id: 310, name: 'ผ้าพันแผล', icon: '🧻' },
            { id: 311, name: 'ยาแก้ไอ', icon: '🥃' }, { id: 312, name: 'น้ำเกลือ', icon: '💧' },
            { id: 313, name: 'วิตามินซี', icon: '🍋' }, { id: 314, name: 'ถุงน้ำร้อน', icon: '🎒' },
            { id: 315, name: 'หน้ากาก', icon: '😷' },
        ],
    },
    {
        id: 'desk-drawer', name: 'ลิ้นชักโต๊ะ', icon: '🗄️', actionText: 'ดันลิ้นชักปิด...',
        items: [
            { id: 401, name: 'ดินสอ', icon: '✏️' }, { id: 402, name: 'ไม้บรรทัด', icon: '📏' },
            { id: 403, name: 'ยางลบ', icon: '🧽' }, { id: 404, name: 'คลิปหนีบ', icon: '📎' },
            { id: 405, name: 'แม็กเย็บ', icon: '🖇️' }, { id: 406, name: 'เทปกาว', icon: '📼' },
            { id: 407, name: 'กรรไกร', icon: '✂️' }, { id: 408, name: 'สมุดจด', icon: '📔' },
            { id: 409, name: 'แว่นขยาย', icon: '🔍' }, { id: 410, name: 'แสตมป์', icon: '📮' },
            { id: 411, name: 'เครื่องคิดเลข', icon: '🧮' }, { id: 412, name: 'ซองจดหมาย', icon: '✉️' },
            { id: 413, name: 'กาวน้ำ', icon: '💧' }, { id: 414, name: 'ตราปั๊ม', icon: '💮' },
            { id: 415, name: 'นามบัตร', icon: '📇' },
        ],
    },
    {
        id: 'merit-bucket', name: 'ถังสังฆทาน', icon: '🪷', actionText: 'หุ้มพลาสติกปิด...',
        items: [
            { id: 501, name: 'สบู่', icon: '🧼' }, { id: 502, name: 'แปรงสีฟัน', icon: '🪥' },
            { id: 503, name: 'ผงซักฟอก', icon: '🧺' }, { id: 504, name: 'แชมพู', icon: '🧴' },
            { id: 505, name: 'ทิชชู่', icon: '🧻' }, { id: 506, name: 'น้ำดื่ม', icon: '💧' },
            { id: 507, name: 'ใบชา', icon: '🍵' }, { id: 508, name: 'ยาสามัญ', icon: '💊' },
            { id: 509, name: 'ไฟฉาย', icon: '🔦' }, { id: 510, name: 'ถ่าน', icon: '🔋' },
            { id: 511, name: 'ไม้ขีดไฟ', icon: '🔥' }, { id: 512, name: 'จีวร', icon: '👘' },
            { id: 513, name: 'ธูป', icon: '🕯️' }, { id: 514, name: 'เทียน', icon: '🕯️' },
            { id: 515, name: 'ข้าวสาร', icon: '🍚' },
        ],
    },
]);
