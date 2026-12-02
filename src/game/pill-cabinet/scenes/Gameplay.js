import Phaser from 'phaser';
import { EventBus } from '../../../core/EventBus.js';
import SessionStorageManager from '../../../core/session-storage-manager.js';
import ReplayLogBuffer from '../../../core/replay-log-buffer.js';
import { ReplayEvent } from '../../../core/replay-event.js';
import { createThaiText } from '../../../util/thai-text.js';
import { showLevelCompleteEffect } from '../../common/ui-elements/scripts/level-complete-effect.js';
import {
    Colors,
    Config,
    GameOverSetting,
    GameplayText,
    LevelConfig,
    PackageType,
    PillTemplates,
    StartMenuSetting,
} from '../constants.js';

const EMOJI_FONT = '"Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif';

const Depth = Object.freeze({
    background: -10,
    panel: 2,
    cabinet: 3,
    shelf: 4,
    item: 10,
    dragging: 50,
    button: 60,
    popup: 200,
});

// Game-space layout (canvas is 1100 x 2000). The DOM top bar covers roughly the first 210px.
// The shelves and the inventory share one inner width, so a unit of item size is the same
// number of pixels everywhere — judging widths by eye is the whole game.
const Layout = Object.freeze({
    marginX: 60,
    statusY: 290,
    statusH: 100,
    cabinetTop: 370,
    cabinetPadding: 28,
    cabinetBorder: 10,
    cabinetRadius: 36,
    shelfH: 140,
    shelfLip: 18,
    shelfGap: 26,
    shelfRadius: 12,
    itemH: 116,
    itemMinH: 80,
    trayGapTop: 30,
    trayBottom: 1960,
    trayPadding: 28,
    trayColGap: 16,
    trayRowGap: 16,
    trayRadius: 40,
    // Same button as missing-item (start-panel button proportions scaled by 1.1).
    buttonW: 724,
    buttonH: 250,
    buttonRadius: 107,
    buttonBorder: 14,
    buttonInnerShadow: 11,
    buttonFontSize: 88,
    buttonBottom: 1930,
});

const Phase = Object.freeze({
    PLAY: 'play',
    REVEAL_PENDING: 'reveal-pending',
    COMPLETE: 'complete',
    REVEALED: 'revealed',
    GAME_OVER: 'game-over',
});

const TRAY = -1;

export default class GameplayScene extends Phaser.Scene {
    constructor() {
        super('pill-cabinet-gameplay-scene');
    }

    init(data = {}) {
        const level = data.level ?? Number(SessionStorageManager.get('selected_game_level'));
        this.level = LevelConfig[level] ? level : StartMenuSetting.defaultLevel;
        this.levelConfig = LevelConfig[this.level];

        this.score = 0;
        this.timeLeftMs = Config.TimeLimitSeconds * 1000;
        this.lastShownSecond = Config.TimeLimitSeconds;
        this.isGameEnded = false;

        this.phase = null;
        this.round = 0;
        this.consecutiveMistakes = 0;

        this.items = [];
        this.trayItems = [];
        this.shelves = [];
        this.dragging = null;
        this.hoverShelf = null;
        this.itemH = Layout.itemH;
        this.statusResetTimer = null;

        this.replayLog = new ReplayLogBuffer();
    }

    create() {
        EventBus.emit('minigame:show-hud');
        EventBus.emit('minigame:score', { score: this.score });
        EventBus.emit('minigame:tick', {
            timeLeft: Config.TimeLimitSeconds,
            maxTime: Config.TimeLimitSeconds,
            updateProgress: false,
        });

        this.computeLayout();
        this.createBackground();
        this.createStatusPanel();
        this.createCabinet();
        this.createTrayPanel();
        this.createActionButton();
        this.setupDragInput();

        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
            this.isGameEnded = true;
            this.input.off('dragstart', this.onDragStart, this);
            this.input.off('drag', this.onDrag, this);
            this.input.off('dragend', this.onDragEnd, this);
        });

        this.startRound();
    }

    update(time, delta) {
        // As in the prototype, the clock stops while a solved round or the answer is on screen.
        if (this.isGameEnded || (this.phase !== Phase.PLAY && this.phase !== Phase.REVEAL_PENDING)) {
            return;
        }

        this.timeLeftMs = Math.max(0, this.timeLeftMs - delta);
        const seconds = Math.ceil(this.timeLeftMs / 1000);

        if (seconds !== this.lastShownSecond) {
            this.lastShownSecond = seconds;
            EventBus.emit('minigame:tick', {
                timeLeft: seconds,
                maxTime: Config.TimeLimitSeconds,
                updateProgress: false,
            });
        }

        if (this.timeLeftMs <= 0) {
            this.endGame();
        }
    }

    // =======================================================================
    // ROUND FLOW
    // =======================================================================

    startRound() {
        if (this.isGameEnded) {
            return;
        }

        this.teardownRound();

        this.round += 1;
        this.phase = Phase.PLAY;
        this.consecutiveMistakes = 0;

        const roundItems = this.generateRoundItems();
        this.itemH = this.computeItemHeight(roundItems);

        this.items = roundItems.map((spec, index) => this.createItem({ ...spec, id: index }));
        this.trayItems = [...this.items];

        this.shelves.forEach((shelf) => {
            shelf.items = [];
            this.drawShelf(shelf, 'normal');
        });

        this.trayPanel.setVisible(true);
        this.hideActionButton();
        this.setIdleStatus();
        this.layoutTray(false);

        this.replayLog.addCorrectEvent(ReplayEvent.Global.ROUND_START, true);
        this.replayLog.addEvent(ReplayEvent.PillCabinet.ROUND_SHOWN, {
            data: this.round,
            answer: {
                shelves: this.levelConfig.shelves,
                capacity: Config.ShelfCapacity,
                items: this.items.map((item) => ({
                    id: item.id,
                    size: item.size,
                    medicine: item.template.id,
                    target: item.target,
                })),
            },
        });
    }

    /**
     * Same generator as the prototype: each shelf is split into pieces of 3–6 units until it is
     * exactly full (the last piece takes whatever is left, so 1- and 2-unit pieces can appear),
     * then `decoys` extra 3–6 unit pieces that belong nowhere are added and everything is shuffled.
     * `target` is the shelf a piece came from (-1 for decoys) and is only used for the reveal —
     * any arrangement that fills every shelf exactly wins.
     */
    generateRoundItems() {
        const { shelves, decoys } = this.levelConfig;
        const items = [];
        const randomTemplate = () => Phaser.Utils.Array.GetRandom(PillTemplates);
        const randomSize = () => Phaser.Math.Between(Config.ItemSizeMin, Config.ItemSizeMax);

        for (let s = 0; s < shelves; s++) {
            let remain = Config.ShelfCapacity;
            while (remain > 0) {
                const size = Math.min(remain > Config.ItemSizeMin ? randomSize() : remain, remain);
                items.push({ size, template: randomTemplate(), target: s });
                remain -= size;
            }
        }

        for (let d = 0; d < decoys; d++) {
            items.push({ size: randomSize(), template: randomTemplate(), target: TRAY });
        }

        return Phaser.Utils.Array.Shuffle(items);
    }

    processDrop(item, shelf) {
        const used = this.shelfUsed(shelf, item);
        const fits = used + item.size <= Config.ShelfCapacity;

        this.replayLog.addAnswerEvent(ReplayEvent.Global.ANSWER_SUBMITTED, {
            round: this.round,
            itemId: item.id,
            size: item.size,
            shelf: shelf.index,
            from: item.location,
            used,
            capacity: Config.ShelfCapacity,
        }, fits);

        if (fits) {
            this.consecutiveMistakes = 0;
            this.moveItemToShelf(item, shelf);
            EventBus.emit('audio:play', 'ui:click');
            this.checkWinCondition();
            return;
        }

        this.consecutiveMistakes += 1;
        this.layoutLocation(item.location);
        this.flashShelfError(shelf);
        EventBus.emit('audio:play', 'pill-cabinet:wrong');
        this.showPopupText(GameplayText.misfitPopup, this.cabinetCenterX, shelf.y + shelf.h / 2, Colors.wrongPopup);

        if (this.consecutiveMistakes >= Config.MaxConsecutiveMistakes) {
            this.phase = Phase.REVEAL_PENDING;
            this.time.delayedCall(Config.RevealDelayMs, () => this.revealAnswer());
            return;
        }

        this.setStatus(GameplayText.misfit(this.consecutiveMistakes, Config.MaxConsecutiveMistakes), {
            fill: Colors.statusWrong,
            color: Colors.wrongPopup,
        });
        this.statusResetTimer?.remove();
        this.statusResetTimer = this.time.delayedCall(Config.WrongFeedbackMs, () => {
            if (this.phase === Phase.PLAY) {
                this.setIdleStatus();
            }
        });
    }

    checkWinCondition() {
        const allFull = this.shelves.every((shelf) => this.shelfUsed(shelf) === Config.ShelfCapacity);
        if (allFull) {
            this.completeRound();
        }
    }

    completeRound() {
        this.phase = Phase.COMPLETE;
        this.statusResetTimer?.remove();
        this.setItemsDraggable(false);

        const points = this.levelConfig.score;
        this.score += points;
        EventBus.emit('minigame:score', { score: this.score });

        this.shelves.forEach((shelf) => this.drawShelf(shelf, 'full'));
        this.setStatus(GameplayText.complete, { fill: Colors.statusComplete });
        this.showPopupText(`+${points}`, this.cabinetCenterX, this.cabinetTop + this.cabinetH / 2, Colors.scorePopup);
        showLevelCompleteEffect();
        EventBus.emit('audio:play', 'pill-cabinet:correct');

        this.replayLog.addCorrectEvent(ReplayEvent.Global.ROUND_COMPLETED, true);

        this.time.delayedCall(Config.NextRoundDelayMs, () => this.startRound());
    }

    // Three misfits in a row: lay the generated solution out in the cabinet itself.
    revealAnswer() {
        if (this.isGameEnded || this.phase !== Phase.REVEAL_PENDING) {
            return;
        }

        this.phase = Phase.REVEALED;
        this.statusResetTimer?.remove();
        this.setItemsDraggable(false);

        this.shelves.forEach((shelf) => {
            shelf.items = this.items.filter((item) => item.target === shelf.index);
            shelf.items.forEach((item) => {
                item.location = shelf.index;
            });
            this.layoutShelf(shelf, true);
            this.drawShelf(shelf, 'full');
        });

        this.trayItems = this.items.filter((item) => item.target === TRAY);
        this.trayItems.forEach((item) => {
            item.location = TRAY;
            this.tweens.killTweensOf(item.container);
            this.tweens.add({ targets: item.container, alpha: 0, duration: 250 });
        });
        this.trayPanel.setVisible(false);

        this.setStatus(GameplayText.reveal, { fill: Colors.statusReveal, color: Colors.text });
        this.showActionButton(GameplayText.nextButton, () => this.startRound());

        this.replayLog.addEvent(ReplayEvent.PillCabinet.ROUND_REVEALED, {
            data: this.round,
            answer: this.shelves.map((shelf) => shelf.items.map((item) => item.id)),
        });
        this.replayLog.addCorrectEvent(ReplayEvent.Global.ROUND_COMPLETED, false);
    }

    endGame() {
        if (this.isGameEnded) {
            return;
        }

        this.isGameEnded = true;
        this.phase = Phase.GAME_OVER;
        this.statusResetTimer?.remove();
        this.hideActionButton();
        this.cancelDrag();
        this.setItemsDraggable(false);

        EventBus.emit('minigame:tick', { timeLeft: 0, maxTime: Config.TimeLimitSeconds, updateProgress: false });
        this.setStatus(GameplayText.timeUp, { fill: Colors.statusWrong, color: Colors.wrongPopup });
        EventBus.emit('audio:play', 'pill-cabinet:endgame');

        this.replayLog.addEvent(ReplayEvent.PillCabinet.FINAL_SCORE, { data: this.score });
        this.replayLog.pushToDatabase();

        // Congratulate the player for the session, then wait for the effect (1.5s) to finish
        // before the game-over panel opens (same as fry-food).
        showLevelCompleteEffect();

        // Score is saved by the shell's game-over handler (src/main.js), as for missing-item.
        this.time.delayedCall(1500, () => {
            EventBus.emit('minigame:game-over', {
                score: this.score,
                level: this.level,
                panelBorderColor: GameOverSetting.panelBorderColor,
                panelHeaderColor: GameOverSetting.panelHeaderColor,
                resultImage: GameOverSetting.resultImage,
            });
        });
    }

    teardownRound() {
        this.statusResetTimer?.remove();
        this.statusResetTimer = null;
        this.dragging = null;
        this.hoverShelf = null;

        this.items.forEach((item) => {
            this.tweens.killTweensOf(item.container);
            item.container.destroy();
        });
        this.items = [];
        this.trayItems = [];
        this.shelves.forEach((shelf) => {
            shelf.items = [];
        });
    }

    // =======================================================================
    // DRAGGING
    // =======================================================================

    setupDragInput() {
        // A tap shouldn't count as a drop (it would re-append a shelved item to the shelf end).
        this.input.dragDistanceThreshold = 8;
        this.input.on('dragstart', this.onDragStart, this);
        this.input.on('drag', this.onDrag, this);
        this.input.on('dragend', this.onDragEnd, this);
    }

    onDragStart(pointer, gameObject) {
        const item = gameObject.getData('item');
        if (!item || this.phase !== Phase.PLAY || this.dragging) {
            return;
        }

        this.dragging = item;
        this.tweens.killTweensOf(item.container);
        item.container.setDepth(Depth.dragging).setScale(1.05).setAlpha(0.85);
    }

    onDrag(pointer, gameObject, dragX, dragY) {
        const item = this.dragging;
        if (!item || item.container !== gameObject) {
            return;
        }

        gameObject.setPosition(dragX, dragY);

        const shelf = this.findShelfAt(pointer.worldX, pointer.worldY) ?? this.findShelfAt(dragX, dragY);
        if (shelf !== this.hoverShelf) {
            if (this.hoverShelf) {
                this.drawShelf(this.hoverShelf, 'normal');
            }
            if (shelf) {
                this.drawShelf(shelf, 'hover');
            }
            this.hoverShelf = shelf;
        }
    }

    onDragEnd(pointer, gameObject) {
        const item = this.dragging;
        if (!item || item.container !== gameObject) {
            return;
        }

        this.dragging = null;
        this.restoreItemLook(item);
        if (this.hoverShelf) {
            this.drawShelf(this.hoverShelf, 'normal');
            this.hoverShelf = null;
        }

        if (this.phase !== Phase.PLAY) {
            this.layoutLocation(item.location);
            return;
        }

        const shelf = this.findShelfAt(pointer.worldX, pointer.worldY)
            ?? this.findShelfAt(item.container.x, item.container.y);

        if (shelf) {
            this.processDrop(item, shelf);
        } else if (this.isInTray(pointer.worldX, pointer.worldY) && item.location !== TRAY) {
            this.moveItemToTray(item);
        } else {
            this.layoutLocation(item.location);
        }
    }

    cancelDrag() {
        const item = this.dragging;
        if (!item) {
            return;
        }

        this.dragging = null;
        this.restoreItemLook(item);
        if (this.hoverShelf) {
            this.drawShelf(this.hoverShelf, 'normal');
            this.hoverShelf = null;
        }
        this.layoutLocation(item.location);
    }

    restoreItemLook(item) {
        item.container.setDepth(Depth.item).setScale(1).setAlpha(1);
    }

    setItemsDraggable(enabled) {
        this.items.forEach((item) => {
            if (item.container.input) {
                this.input.setDraggable(item.container, enabled);
            }
        });
    }

    findShelfAt(x, y) {
        return this.shelves.find((shelf) => (
            x >= shelf.hit.left && x <= shelf.hit.right && y >= shelf.hit.top && y <= shelf.hit.bottom
        )) ?? null;
    }

    isInTray(x, y) {
        const t = this.trayRect;
        return x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h;
    }

    // =======================================================================
    // ITEM PLACEMENT
    // =======================================================================

    shelfUsed(shelf, except = null) {
        return shelf.items.reduce((sum, item) => (item === except ? sum : sum + item.size), 0);
    }

    detachItem(item) {
        if (item.location === TRAY) {
            Phaser.Utils.Array.Remove(this.trayItems, item);
        } else {
            Phaser.Utils.Array.Remove(this.shelves[item.location].items, item);
        }
    }

    moveItemToShelf(item, shelf) {
        const from = item.location;
        this.detachItem(item);
        shelf.items.push(item);
        item.location = shelf.index;

        if (from !== shelf.index) {
            this.layoutLocation(from);
        }
        this.layoutShelf(shelf, true);
    }

    moveItemToTray(item) {
        const from = item.location;
        this.detachItem(item);
        this.trayItems.push(item);
        item.location = TRAY;

        this.layoutLocation(from);
        this.layoutTray(true);

        this.replayLog.addEvent(ReplayEvent.PillCabinet.ITEM_RETURNED, {
            data: this.round,
            answer: { itemId: item.id, size: item.size, fromShelf: from },
        });
    }

    layoutLocation(location) {
        if (location === TRAY) {
            this.layoutTray(true);
        } else {
            this.layoutShelf(this.shelves[location], true);
        }
    }

    // Items stand on the shelf floor, packed from the left (flex-end + append, as in the prototype).
    layoutShelf(shelf, animate) {
        let x = shelf.x;
        shelf.items.forEach((item) => {
            this.placeItem(item, x + item.w / 2, shelf.y + shelf.h - this.itemH / 2, animate);
            x += item.w;
        });
    }

    // Rows of items, wrapped like the prototype's flex-wrap inventory, centred horizontally.
    layoutTray(animate) {
        const rows = this.packTrayRows(this.trayItems);
        const t = this.trayRect;
        const innerTop = t.y + Layout.trayPadding;
        const innerH = t.h - Layout.trayPadding * 2;

        // Normally rows are itemH + gap apart; squeeze the gap if items were dragged back in an
        // order that wraps into more rows than were planned for.
        let pitch = this.itemH + Layout.trayRowGap;
        if (rows.length > 1 && rows.length * this.itemH + (rows.length - 1) * Layout.trayRowGap > innerH) {
            pitch = (innerH - this.itemH) / (rows.length - 1);
        }

        rows.forEach((row, rowIndex) => {
            const rowW = row.reduce((sum, item) => sum + item.w, 0) + (row.length - 1) * Layout.trayColGap;
            let x = this.cabinetCenterX - rowW / 2;
            const y = innerTop + this.itemH / 2 + rowIndex * pitch;
            row.forEach((item) => {
                this.placeItem(item, x + item.w / 2, y, animate);
                x += item.w + Layout.trayColGap;
            });
        });
    }

    packTrayRows(items) {
        const maxW = this.innerW;
        const rows = [];
        let row = [];
        let rowW = 0;

        items.forEach((item) => {
            const w = this.unitW * item.size;
            const needed = row.length === 0 ? w : rowW + Layout.trayColGap + w;
            if (row.length > 0 && needed > maxW) {
                rows.push(row);
                row = [];
                rowW = 0;
            }
            rowW = row.length === 0 ? w : rowW + Layout.trayColGap + w;
            row.push(item);
        });
        if (row.length > 0) {
            rows.push(row);
        }
        return rows;
    }

    /** Item height for the round: full height unless all items together wouldn't fit the tray. */
    computeItemHeight(roundItems) {
        const rows = this.packTrayRows(roundItems).length;
        const innerH = this.trayRect.h - Layout.trayPadding * 2;
        const fit = (innerH - (rows - 1) * Layout.trayRowGap) / rows;
        return Math.floor(Phaser.Math.Clamp(fit, Layout.itemMinH, Layout.itemH));
    }

    placeItem(item, x, y, animate) {
        this.tweens.killTweensOf(item.container);
        if (!animate) {
            item.container.setPosition(x, y);
            return;
        }
        this.tweens.add({ targets: item.container, x, y, duration: 180, ease: 'Sine.easeOut' });
    }

    // =======================================================================
    // LAYOUT & STATIC UI
    // =======================================================================

    computeLayout() {
        const { width } = this.scale;
        const contentW = width - Layout.marginX * 2;
        const shelves = this.levelConfig.shelves;

        this.contentW = contentW;
        this.cabinetCenterX = width / 2;
        this.innerW = contentW - Layout.cabinetPadding * 2;
        this.unitW = this.innerW / Config.ShelfCapacity;

        this.cabinetTop = Layout.cabinetTop;
        const shelfTotal = Layout.shelfH + Layout.shelfLip;
        this.cabinetH = Layout.cabinetPadding * 2 + shelves * shelfTotal + (shelves - 1) * Layout.shelfGap;
        const cabinetBottom = this.cabinetTop + this.cabinetH;

        const left = Layout.marginX + Layout.cabinetPadding;
        this.shelfRects = [];
        for (let i = 0; i < shelves; i++) {
            const y = this.cabinetTop + Layout.cabinetPadding + i * (shelfTotal + Layout.shelfGap);
            // Generous drop area: half the gap to each neighbour, more above the first shelf and
            // below the last one, and the cabinet's side padding.
            this.shelfRects.push({
                x: left,
                y,
                w: this.innerW,
                h: Layout.shelfH,
                hit: {
                    left: Layout.marginX,
                    right: Layout.marginX + contentW,
                    top: i === 0 ? y - 60 : y - Layout.shelfGap / 2,
                    bottom: i === shelves - 1 ? cabinetBottom + 15 : y + shelfTotal + Layout.shelfGap / 2,
                },
            });
        }

        const trayTop = cabinetBottom + Layout.trayGapTop;
        this.trayRect = {
            x: Layout.marginX,
            y: trayTop,
            w: contentW,
            h: Layout.trayBottom - trayTop,
        };
    }

    createBackground() {
        const { width, height } = this.scale;
        const bg = this.add.graphics();
        bg.fillGradientStyle(Colors.backgroundTop, Colors.backgroundTop, Colors.backgroundBottom, Colors.backgroundBottom, 1);
        bg.fillRect(0, 0, width, height);
        bg.setDepth(Depth.background);
    }

    createStatusPanel() {
        const w = this.contentW;
        const h = Layout.statusH;

        this.statusContainer = this.add.container(this.scale.width / 2, Layout.statusY).setDepth(Depth.panel);
        this.statusBg = this.add.graphics();
        this.statusText = createThaiText(this, 0, 0, '', {
            fontSize: '46px',
            fontStyle: 'bold',
            color: Colors.text,
            align: 'center',
        }, { origin: 0.5 });

        this.statusContainer.add([this.statusBg, this.statusText]);
        this.statusSize = { w, h };
    }

    setIdleStatus() {
        this.setStatus(GameplayText.instruction, {
            fill: Colors.statusIdle,
            stroke: Colors.statusIdleStroke,
            color: Colors.statusIdleText,
            pulse: true,
        });
    }

    setStatus(text, { fill, stroke = Colors.paperStroke, color = Colors.text, pulse = false } = {}) {
        const { w, h } = this.statusSize;
        this.drawPaper(this.statusBg, w, h, { fill, stroke, shadow: 8 });

        this.statusText.setScale(1);
        this.statusText.setColor(color);
        this.statusText.setText(text);
        const maxW = w - 60;
        if (this.statusText.width > maxW) {
            this.statusText.setScale(maxW / this.statusText.width);
        }

        this.tweens.killTweensOf(this.statusContainer);
        this.statusContainer.setScale(1.04);
        this.tweens.add({
            targets: this.statusContainer,
            scale: 1,
            duration: 180,
            ease: 'Sine.easeOut',
            onComplete: () => {
                if (pulse) {
                    // Gentle pulse, like the prototype's instruction box.
                    this.tweens.add({
                        targets: this.statusContainer,
                        scale: 1.02,
                        duration: 750,
                        yoyo: true,
                        repeat: -1,
                        ease: 'Sine.easeInOut',
                    });
                }
            },
        });
    }

    createCabinet() {
        const cabinet = this.add.graphics().setDepth(Depth.cabinet);
        const b = Layout.cabinetBorder;
        cabinet.fillStyle(Colors.cabinetBorder, 1);
        cabinet.fillRoundedRect(Layout.marginX, this.cabinetTop, this.contentW, this.cabinetH, Layout.cabinetRadius);
        cabinet.fillStyle(Colors.cabinet, 1);
        cabinet.fillRoundedRect(Layout.marginX + b, this.cabinetTop + b, this.contentW - b * 2, this.cabinetH - b * 2, Layout.cabinetRadius - b);

        this.shelves = this.shelfRects.map((rect, index) => {
            // Shelf graphics are drawn in world coordinates inside a container at (0, 0), so the
            // misfit shake can move the container (and the items on it) sideways.
            const container = this.add.container(0, 0).setDepth(Depth.shelf);
            const bg = this.add.graphics();
            container.add(bg);
            const shelf = { index, ...rect, container, bg, items: [] };
            this.drawShelf(shelf, 'normal');
            return shelf;
        });
    }

    drawShelf(shelf, state) {
        const g = shelf.bg;
        const fill = {
            normal: Colors.shelf,
            hover: Colors.shelfHover,
            error: Colors.shelfError,
            full: Colors.shelfFull,
        }[state] ?? Colors.shelf;
        const lip = state === 'error' ? Colors.shelfErrorLip : Colors.shelfLip;
        const r = Layout.shelfRadius;

        g.clear();
        g.fillStyle(lip, 1);
        g.fillRoundedRect(shelf.x, shelf.y, shelf.w, shelf.h + Layout.shelfLip, r);
        g.fillStyle(fill, 1);
        g.fillRoundedRect(shelf.x, shelf.y, shelf.w, shelf.h, { tl: r, tr: r, bl: 0, br: 0 });
        // Inset shadow along the top edge
        g.fillStyle(0x000000, 0.05);
        g.fillRoundedRect(shelf.x, shelf.y, shelf.w, 14, { tl: r, tr: r, bl: 0, br: 0 });
    }

    flashShelfError(shelf) {
        this.drawShelf(shelf, 'error');

        const targets = [shelf.container, ...shelf.items.map((item) => item.container)];
        targets.forEach((target) => {
            const startX = target.x;
            this.tweens.add({
                targets: target,
                x: startX + 12,
                duration: 50,
                yoyo: true,
                repeat: 2,
                ease: 'Sine.easeInOut',
                onComplete: () => target.setX(startX),
            });
        });

        this.time.delayedCall(300, () => {
            if (this.phase === Phase.PLAY || this.phase === Phase.REVEAL_PENDING) {
                this.drawShelf(shelf, this.hoverShelf === shelf ? 'hover' : 'normal');
            }
        });
    }

    createTrayPanel() {
        const t = this.trayRect;
        this.trayPanel = this.add.graphics().setDepth(Depth.panel);
        this.trayPanel.fillStyle(Colors.inventory, 1);
        this.trayPanel.fillRoundedRect(t.x, t.y, t.w, t.h, Layout.trayRadius);
        this.trayPanel.lineStyle(6, Colors.inventoryBorder, 1);
        this.trayPanel.strokeRoundedRect(t.x, t.y, t.w, t.h, Layout.trayRadius);
    }

    // =======================================================================
    // ITEMS
    // =======================================================================

    createItem({ id, size, template, target }) {
        const w = this.unitW * size;
        const h = this.itemH;
        const container = this.add.container(0, 0).setDepth(Depth.item);
        const g = this.add.graphics();
        container.add(g);

        const bands = this.drawPackage(g, w, h, template);
        container.add(this.createItemLabel(template, w, h, bands));

        const item = { id, size, template, target, w, container, location: TRAY };
        container.setData('item', item);
        container.setInteractive({
            hitArea: new Phaser.Geom.Rectangle(-w / 2, -h / 2, w, h),
            hitAreaCallback: Phaser.Geom.Rectangle.Contains,
            draggable: true,
            useHandCursor: true,
        });
        this.input.setDraggable(container);

        return item;
    }

    /**
     * Draws one package centred on (0, 0) — the prototype's CSS shapes in Phaser graphics.
     * Returns the height of the top and bottom bands so the label can sit between them.
     */
    drawPackage(g, w, h, template) {
        const x = -w / 2;
        const y = -h / 2;
        const clamp = (v) => Math.min(v, w / 2, h / 2);
        const radius = (tl, tr, br, bl) => ({ tl: clamp(tl), tr: clamp(tr), br: clamp(br), bl: clamp(bl) });

        let shape = radius(14, 14, 14, 14);
        let top = 0;
        let bottom = 0;

        switch (template.type) {
            case PackageType.BOTTLE: shape = radius(30, 30, 6, 6); top = 26; break;
            case PackageType.JAR: shape = radius(10, 10, 20, 20); top = 30; break;
            case PackageType.TUBE: shape = radius(10, 10, 30, 30); top = 16; bottom = 22; break;
            case PackageType.INHALER: shape = radius(50, 50, 10, 10); top = 36; break;
            case PackageType.SACHET: shape = radius(6, 6, 6, 6); break;
            default: break;
        }

        // Drop shadow + body
        g.fillStyle(0x000000, 0.15);
        g.fillRoundedRect(x, y + 7, w, h, shape);
        g.fillStyle(template.color, 1);
        g.fillRoundedRect(x, y, w, h, shape);

        const topBand = (color, alpha, bandH) => {
            g.fillStyle(color, alpha);
            g.fillRoundedRect(x, y, w, bandH, { tl: shape.tl, tr: shape.tr, bl: 0, br: 0 });
        };

        switch (template.type) {
            case PackageType.BLISTER: {
                g.fillStyle(0xFFFFFF, 0.7);
                const step = 38;
                const cols = Math.max(1, Math.floor((w - 20) / step));
                const rows = Math.max(1, Math.floor((h - 20) / step));
                const ox = -((cols - 1) * step) / 2;
                const oy = -((rows - 1) * step) / 2;
                for (let c = 0; c < cols; c++) {
                    for (let r = 0; r < rows; r++) {
                        g.fillCircle(ox + c * step, oy + r * step, 10);
                    }
                }
                break;
            }
            case PackageType.BOTTLE:
            case PackageType.INHALER:
                topBand(0xFFFFFF, 1, top);
                break;
            case PackageType.JAR:
                topBand(0x000000, 0.15, top);
                break;
            case PackageType.TUBE:
                // Crimped seal on top, white cap at the bottom
                g.lineStyle(5, 0x000000, 0.3);
                this.strokeDashed(g, x + 8, y + top / 2, x + w - 8, y + top / 2, 14, 9);
                g.fillStyle(0xFFFFFF, 1);
                g.fillRoundedRect(x, y + h - bottom, w, bottom, { tl: 0, tr: 0, bl: shape.bl, br: shape.br });
                break;
            default:
                break;
        }

        // Outline (dashed edge for sachets)
        if (template.type === PackageType.SACHET) {
            g.lineStyle(7, Colors.itemOutline, 0.4);
            const inset = 4;
            this.strokeDashed(g, x + inset, y + inset, x + w - inset, y + inset, 16, 10);
            this.strokeDashed(g, x + w - inset, y + inset, x + w - inset, y + h - inset, 16, 10);
            this.strokeDashed(g, x + w - inset, y + h - inset, x + inset, y + h - inset, 16, 10);
            this.strokeDashed(g, x + inset, y + h - inset, x + inset, y + inset, 16, 10);
        } else {
            g.lineStyle(5, Colors.itemOutline, 0.4);
            g.strokeRoundedRect(x, y, w, h, shape);
        }

        return { top, bottom };
    }

    strokeDashed(g, x1, y1, x2, y2, dash, gap) {
        const length = Phaser.Math.Distance.Between(x1, y1, x2, y2);
        const dx = (x2 - x1) / length;
        const dy = (y2 - y1) / length;
        g.beginPath();
        for (let d = 0; d < length; d += dash + gap) {
            const end = Math.min(d + dash, length);
            g.moveTo(x1 + dx * d, y1 + dy * d);
            g.lineTo(x1 + dx * end, y1 + dy * end);
        }
        g.strokePath();
    }

    // "🍊 วิตามินซี" in bold dark text with a white outline; shrunk to fit narrow packages,
    // and only the icon on the narrowest ones.
    createItemLabel(template, w, h, bands) {
        const label = this.add.container(0, (bands.top - bands.bottom) / 2);
        const fontSize = Math.round(h * 0.38);

        const icon = this.add.text(0, 0, template.icon, {
            fontFamily: EMOJI_FONT,
            fontSize: `${fontSize}px`,
            padding: { top: 6, bottom: 6 },
        }).setOrigin(0.5);

        const name = createThaiText(this, 0, 0, template.name, {
            fontSize: `${fontSize}px`,
            fontStyle: 'bold',
            color: Colors.itemText,
            stroke: '#ffffff',
            strokeThickness: 7,
        }, { origin: 0.5 });

        const gap = 8;
        const totalW = icon.width + gap + name.width;
        icon.setX(-totalW / 2 + icon.width / 2);
        name.setX(totalW / 2 - name.width / 2);
        label.add([icon, name]);

        const maxW = w - 20;
        const scale = maxW / totalW;
        if (scale >= 0.5) {
            label.setScale(Math.min(1, scale));
        } else {
            name.setVisible(false);
            icon.setX(0);
            label.setScale(Math.min(1, maxW / icon.width));
        }

        return label;
    }

    // =======================================================================
    // SCORE & FEEDBACK
    // =======================================================================

    showPopupText(text, x, y, color) {
        const popup = createThaiText(this, x, y, text, {
            fontSize: '72px',
            fontStyle: 'bold',
            color,
            stroke: '#ffffff',
            strokeThickness: 10,
        }, { origin: 0.5 });
        popup.setDepth(Depth.popup);

        this.tweens.add({
            targets: popup,
            y: y - 100,
            alpha: 0,
            duration: 1000,
            ease: 'Sine.easeOut',
            onComplete: () => popup.destroy(),
        });
    }

    // =======================================================================
    // ACTION BUTTON (same look and behaviour as missing-item)
    // =======================================================================

    createActionButton() {
        const w = Layout.buttonW;
        const h = Layout.buttonH;

        this.actionButton = this.add.container(this.scale.width / 2, Layout.buttonBottom - h / 2).setDepth(Depth.button);
        this.actionButtonFace = this.add.container(0, 0);

        const image = this.add.image(0, 0, this.createActionButtonTexture());
        this.actionButtonLabel = createThaiText(this, 0, -Layout.buttonInnerShadow / 2, '', {
            fontSize: `${Layout.buttonFontSize}px`,
            fontStyle: 'bold',
            color: Colors.actionButton.text,
        }, { origin: 0.5 });

        this.actionButtonFace.add([image, this.actionButtonLabel]);
        this.actionButton.add(this.actionButtonFace);

        // No setSize(): a sized Container shifts its local origin, so the hit area is declared centred.
        this.actionButton.setInteractive({
            hitArea: new Phaser.Geom.Rectangle(-w / 2, -h / 2, w, h),
            hitAreaCallback: Phaser.Geom.Rectangle.Contains,
            useHandCursor: true,
        });

        const setPressed = (isPressed) => {
            this.tweens.killTweensOf(this.actionButtonFace);
            this.tweens.add({ targets: this.actionButtonFace, scale: isPressed ? 0.95 : 1, duration: 100, ease: 'Sine.easeOut' });
        };

        let pressed = false;
        this.actionButton.on('pointerdown', () => {
            pressed = true;
            setPressed(true);
        });
        this.actionButton.on('pointerout', () => {
            pressed = false;
            setPressed(false);
        });
        this.actionButton.on('pointerup', () => {
            if (!pressed) {
                return;
            }
            pressed = false;
            setPressed(false);

            const onClick = this.actionButtonHandler;
            if (onClick) {
                EventBus.emit('audio:play', 'ui:click');
                onClick();
            }
        });

        this.hideActionButton();
    }

    /** Start-panel button (.result-btn-home--start) painted on a canvas texture (see missing-item). */
    createActionButtonTexture() {
        const key = 'pill-cabinet-action-button';
        if (this.textures.exists(key)) {
            return key;
        }

        const w = Layout.buttonW;
        const h = Layout.buttonH;
        const pad = 40;
        const border = Layout.buttonBorder;
        const inset = Layout.buttonInnerShadow;
        const style = Colors.actionButton;

        const texture = this.textures.createCanvas(key, w + pad * 2, h + pad * 2);
        const ctx = texture.getContext();

        const outerRadius = Layout.buttonRadius;
        const innerRadius = Math.max(0, outerRadius - border);
        const roundedRect = (x, y, rw, rh, r) => {
            ctx.beginPath();
            ctx.moveTo(x + r, y);
            ctx.arcTo(x + rw, y, x + rw, y + rh, r);
            ctx.arcTo(x + rw, y + rh, x, y + rh, r);
            ctx.arcTo(x, y + rh, x, y, r);
            ctx.arcTo(x, y, x + rw, y, r);
            ctx.closePath();
        };

        ctx.save();
        ctx.shadowColor = style.dropShadow;
        ctx.shadowBlur = 22;
        ctx.shadowOffsetY = 11;
        ctx.fillStyle = style.border;
        roundedRect(pad, pad, w, h, outerRadius);
        ctx.fill();
        ctx.restore();

        const ix = pad + border;
        const iy = pad + border;
        const iw = w - border * 2;
        const ih = h - border * 2;

        ctx.save();
        roundedRect(ix, iy, iw, ih, innerRadius);
        ctx.clip();
        ctx.fillStyle = style.innerShadow;
        ctx.fillRect(ix, iy, iw, ih);

        const gradient = ctx.createLinearGradient(0, pad, 0, pad + h);
        gradient.addColorStop(0, style.gradientTop);
        gradient.addColorStop(1, style.gradientBottom);
        ctx.fillStyle = gradient;
        roundedRect(ix, iy - inset, iw, ih, innerRadius);
        ctx.fill();
        ctx.restore();

        texture.refresh();
        return key;
    }

    showActionButton(label, onClick) {
        this.actionButtonLabel.setText(label);
        this.actionButtonHandler = onClick;
        this.actionButton.setVisible(true).setScale(1);
        this.tweens.killTweensOf(this.actionButtonFace);
        this.actionButtonFace.setScale(1);
        if (this.actionButton.input) {
            this.actionButton.input.enabled = true;
        }
    }

    hideActionButton() {
        this.actionButtonHandler = null;
        this.actionButton.setVisible(false);
        if (this.actionButton.input) {
            this.actionButton.input.enabled = false;
        }
    }

    // =======================================================================
    // DRAWING HELPERS
    // =======================================================================

    /** Paper-style rounded card centred on (0, 0): flat drop shadow, fill and outline. */
    drawPaper(g, w, h, { fill, stroke = Colors.paperStroke, strokeWidth = 6, radius = 32, shadow = 10 } = {}) {
        g.clear();
        if (shadow > 0) {
            g.fillStyle(Colors.paperShadow, 1);
            g.fillRoundedRect(-w / 2, -h / 2 + shadow, w, h, radius);
        }
        g.fillStyle(fill, 1);
        g.fillRoundedRect(-w / 2, -h / 2, w, h, radius);
        if (strokeWidth > 0) {
            g.lineStyle(strokeWidth, stroke, 1);
            g.strokeRoundedRect(-w / 2, -h / 2, w, h, radius);
        }
    }
}
