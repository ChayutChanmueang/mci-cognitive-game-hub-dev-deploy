import Phaser from 'phaser';
import { EventBus } from '../../../core/EventBus.js';
import SessionStorageManager from '../../../core/session-storage-manager.js';
import DragDropManager from '../../../core/drag-drop-manager.js';
import ReplayLogBuffer from '../../../core/replay-log-buffer.js';
import { ReplayEvent } from '../../../core/replay-event.js';
import { createThaiText } from '../../../util/thai-text.js';
import { showLevelCompleteEffect } from '../../common/ui-elements/scripts/level-complete-effect.js';
import {
    Categories,
    Colors,
    Config,
    GameOverSetting,
    GameplayText,
    LevelConfig,
    StartMenuSetting,
} from '../constants.js';

const EMOJI_FONT = '"Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif';

const Depth = Object.freeze({
    background: -10,
    panel: 2,
    badge: 3,
    basket: 5,
    tray: 6,
    trayItem: 7,
    button: 8,
    dragging: 50,
    popup: 200,
});

// Game-space layout (canvas is 1100 x 2000). The DOM top bar covers roughly the first 210px.
const Layout = Object.freeze({
    marginX: 60,
    statusY: 300,
    statusH: 110,
    badgeY: 448,
    badgeRadius: 76,
    labelY: 548,
    labelH: 62,
    basketTop: 610,
    basketGap: 28,
    basketCellMax: 260,
    basketBottomGap: 30,
    trayBottom: 1960,
    trayPadding: 24,
    trayHeader: 70,
    trayGap: 20,
    // Start-panel button proportions (658 x 228, 13px border, 10px inner shadow) scaled by 1.1,
    // which is about the size the start panel shows it at.
    buttonW: 724,
    buttonH: 250,
    buttonRadius: 107, // border-radius: 96.93px x 1.1
    buttonBorder: 14,
    buttonInnerShadow: 11,
    buttonFontSize: 88,
    buttonBottom: 1930,
    cardRadius: 32,
});

const Phase = Object.freeze({
    MEMORIZE: 'memorize',
    CLOSING: 'closing',
    GUESS: 'guess',
    COMPLETE: 'complete',
    REVEALED: 'revealed',
    GAME_OVER: 'game-over',
});

function shuffle(array) {
    return Phaser.Utils.Array.Shuffle([...array]);
}

export default class GameplayScene extends Phaser.Scene {
    constructor() {
        super('missing-item-gameplay-scene');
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
        this.currentCategory = null;
        this.originalBasket = [];
        this.displaySlots = [];
        this.missingItems = [];
        this.wrongGuesses = 0;
        this.memorizeStartedAt = 0;

        this.slotViews = [];
        this.trayViews = [];
        this.dropZones = [];
        this.dragDrop = null;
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
        this.createContainerBadge();
        this.createTrayPanel();
        this.createActionButton();

        // DragDropManager hooks scene input; release it so a restarted scene doesn't double-fire.
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
            this.isGameEnded = true;
            this.dragDrop?.destroy();
            this.dragDrop = null;
        });

        this.startRound();
    }

    update(time, delta) {
        // The clock only runs while the player is putting items back (as in the prototype).
        if (this.isGameEnded || this.phase !== Phase.GUESS) {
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
        this.phase = Phase.MEMORIZE;
        this.wrongGuesses = 0;

        this.currentCategory = Phaser.Utils.Array.GetRandom(Categories);
        this.updateContainerBadge(this.currentCategory);

        this.originalBasket = shuffle(this.currentCategory.items).slice(0, this.levelConfig.itemCount);
        this.displaySlots = [...this.originalBasket];
        this.missingItems = [];

        this.createSlotViews();
        this.slotViews.forEach((view, index) => this.setSlotItem(view, this.displaySlots[index]));

        this.setStatus(GameplayText.memorize, Colors.statusMemorize);
        this.setTrayVisible(false);
        this.showActionButton(GameplayText.readyButton, () => this.closeContainer(), { pulse: true });

        this.memorizeStartedAt = this.time.now;

        this.replayLog.addCorrectEvent(ReplayEvent.Global.ROUND_START, true);
        this.replayLog.addEvent(ReplayEvent.MissingItem.ROUND_SHOWN, {
            data: this.round,
            answer: {
                category: this.currentCategory.id,
                items: this.originalBasket.map((item) => item.id),
            },
        });
    }

    // "พร้อมแล้ว" pressed: the container closes for a moment, then reopens empty.
    closeContainer() {
        if (this.phase !== Phase.MEMORIZE) {
            return;
        }

        this.phase = Phase.CLOSING;
        this.hideActionButton();
        this.setStatus(this.currentCategory.actionText, Colors.statusMemorize);

        this.slotViews.forEach((view) => {
            this.tweens.add({
                targets: view.content,
                scale: 0,
                alpha: 0,
                duration: 350,
                ease: 'Back.easeIn',
            });
        });

        this.tweens.add({
            targets: this.badge,
            angle: { from: -8, to: 8 },
            duration: 120,
            yoyo: true,
            repeat: 2,
            onComplete: () => this.badge.setAngle(0),
        });

        this.time.delayedCall(Config.CloseContainerMs, () => this.startGuessPhase());
    }

    startGuessPhase() {
        if (this.isGameEnded || this.phase !== Phase.CLOSING) {
            return;
        }

        this.phase = Phase.GUESS;

        // Every item goes missing — all slots wait to be refilled.
        this.missingItems = [...this.originalBasket];
        this.displaySlots = new Array(this.originalBasket.length).fill(null);

        this.dragDrop = new DragDropManager(this, { overlapDrop: true });
        this.slotViews.forEach((view) => {
            this.setSlotItem(view, null);
            this.registerSlotDropZone(view);
        });

        this.setStatus(GameplayText.guess, Colors.statusGuess);
        this.createTrayItems();
        this.setTrayVisible(true);

        this.replayLog.addEvent(ReplayEvent.MissingItem.GUESS_STARTED, {
            data: Math.round(this.time.now - this.memorizeStartedAt),
        });
    }

    handleDrop(slotView, trayView) {
        if (this.phase !== Phase.GUESS || trayView.used) {
            this.dragDrop?.moveHome(trayView.container);
            return;
        }

        const item = trayView.item;
        const missingIndex = this.missingItems.findIndex((missing) => missing.id === item.id);
        const isCorrect = missingIndex !== -1;

        this.replayLog.addAnswerEvent(ReplayEvent.Global.ANSWER_SUBMITTED, {
            round: this.round,
            category: this.currentCategory.id,
            itemId: item.id,
            itemName: item.name,
            slotIndex: slotView.index,
        }, isCorrect);

        if (isCorrect) {
            this.missingItems.splice(missingIndex, 1);
            this.displaySlots[slotView.index] = item;
            this.setSlotItem(slotView, item, { pop: true });
            this.markTrayItemUsed(trayView);
            this.addScore(Config.ScorePerItem, slotView.x, slotView.y - slotView.size / 2);
            EventBus.emit('audio:play', 'missing-item:correct');

            if (this.missingItems.length === 0) {
                this.completeRound();
            }
            return;
        }

        this.wrongGuesses += 1;
        EventBus.emit('audio:play', 'missing-item:wrong');
        this.dragDrop?.moveHome(trayView.container);
        this.flashTrayItemWrong(trayView);
        this.showPopupText(GameplayText.wrongPopup, slotView.x, slotView.y - slotView.size / 2, Colors.wrongPopup);

        if (this.wrongGuesses >= Config.MaxWrongGuesses) {
            this.revealAnswer();
            return;
        }

        this.setStatus(GameplayText.wrong(this.wrongGuesses, Config.MaxWrongGuesses), Colors.statusWrong);
        this.statusResetTimer?.remove();
        this.statusResetTimer = this.time.delayedCall(Config.WrongFeedbackMs, () => {
            if (this.phase === Phase.GUESS) {
                this.setStatus(GameplayText.guess, Colors.statusGuess);
            }
        });
    }

    completeRound() {
        this.phase = Phase.COMPLETE;
        this.setTrayDraggable(false);
        this.statusResetTimer?.remove();

        this.setStatus(GameplayText.complete, Colors.statusComplete);
        this.setTrayVisible(false);
        showLevelCompleteEffect();

        this.replayLog.addCorrectEvent(ReplayEvent.Global.ROUND_COMPLETED, true);

        this.time.delayedCall(Config.NextRoundDelayMs, () => this.startRound());
    }

    // Too many wrong guesses: fill the remaining slots with the answer, highlighted.
    revealAnswer() {
        this.phase = Phase.REVEALED;
        this.setTrayDraggable(false);
        this.statusResetTimer?.remove();

        const revealedIds = this.missingItems.map((item) => item.id);

        this.missingItems.forEach((item) => {
            const emptyIndex = this.displaySlots.indexOf(null);
            if (emptyIndex !== -1) {
                this.displaySlots[emptyIndex] = item;
                this.setSlotItem(this.slotViews[emptyIndex], item, { revealed: true, pop: true });
            }
        });

        this.setStatus(GameplayText.reveal, Colors.statusReveal);
        this.setTrayVisible(false);
        this.showActionButton(GameplayText.nextButton, () => this.startRound());

        this.replayLog.addEvent(ReplayEvent.MissingItem.ROUND_REVEALED, {
            data: this.round,
            answer: revealedIds,
        });
        this.replayLog.addCorrectEvent(ReplayEvent.Global.ROUND_COMPLETED, false);
    }

    endGame() {
        if (this.isGameEnded) {
            return;
        }

        this.isGameEnded = true;
        this.phase = Phase.GAME_OVER;
        this.setTrayDraggable(false);
        this.statusResetTimer?.remove();
        this.hideActionButton();

        EventBus.emit('minigame:tick', { timeLeft: 0, maxTime: Config.TimeLimitSeconds, updateProgress: false });
        this.setStatus(GameplayText.timeUp, Colors.statusWrong);
        EventBus.emit('audio:play', 'missing-item:endgame');

        this.replayLog.addEvent(ReplayEvent.MissingItem.FINAL_SCORE, { data: this.score });
        this.replayLog.pushToDatabase();

        // Congratulate the player for the session, then wait for the effect (1.5s) to finish
        // before the game-over panel opens (same as fry-food).
        showLevelCompleteEffect();

        // Score is saved by the shell's game-over handler (src/main.js), as for fry-food.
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

        this.dragDrop?.destroy();
        this.dragDrop = null;

        this.dropZones.forEach((zone) => zone.destroy());
        this.dropZones = [];

        this.slotViews.forEach((view) => {
            this.tweens.killTweensOf([view.container, view.content]);
            view.container.destroy();
        });
        this.slotViews = [];

        this.trayViews.forEach((view) => {
            this.tweens.killTweensOf(view.container);
            view.container.destroy();
        });
        this.trayViews = [];
    }

    // =======================================================================
    // SCORE & FEEDBACK
    // =======================================================================

    addScore(points, x, y) {
        this.score += points;
        EventBus.emit('minigame:score', { score: this.score });
        this.showPopupText(`+${points}`, x, y, Colors.scorePopup);
    }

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

    flashTrayItemWrong(trayView) {
        this.drawTrayItemBg(trayView, Colors.trayItemWrong);

        this.tweens.add({
            targets: trayView.container,
            angle: { from: -6, to: 6 },
            duration: 80,
            yoyo: true,
            repeat: 2,
            onComplete: () => trayView.container.setAngle(0),
        });

        this.time.delayedCall(Config.WrongFeedbackMs, () => {
            if (!trayView.used && trayView.container.active) {
                this.drawTrayItemBg(trayView, Colors.paper);
            }
        });
    }

    // =======================================================================
    // LAYOUT
    // =======================================================================

    computeLayout() {
        const { width } = this.scale;
        const cfg = this.levelConfig;
        const contentW = width - Layout.marginX * 2;

        // Tray (bottom)
        const trayCols = cfg.trayColumns;
        const trayRows = Math.ceil(cfg.traySize / trayCols);
        const trayInnerW = contentW - Layout.trayPadding * 2;
        const trayItem = Math.floor(Math.min(
            cfg.trayItemSize,
            (trayInnerW - (trayCols - 1) * Layout.trayGap) / trayCols,
        ));
        const trayGridH = trayRows * trayItem + (trayRows - 1) * Layout.trayGap;
        const trayH = Layout.trayPadding * 2 + Layout.trayHeader + trayGridH;
        const trayTop = Layout.trayBottom - trayH;

        const traySlots = [];
        for (let i = 0; i < cfg.traySize; i++) {
            const row = Math.floor(i / trayCols);
            const col = i % trayCols;
            const inRow = Math.min(trayCols, cfg.traySize - row * trayCols);
            const rowW = inRow * trayItem + (inRow - 1) * Layout.trayGap;
            traySlots.push({
                x: width / 2 - rowW / 2 + trayItem / 2 + col * (trayItem + Layout.trayGap),
                y: trayTop + Layout.trayPadding + Layout.trayHeader + trayItem / 2 + row * (trayItem + Layout.trayGap),
            });
        }

        // Container grid (middle) fills the space between the badge and the tray
        const cols = cfg.basketColumns;
        const rows = Math.ceil(cfg.itemCount / cols);
        const areaTop = Layout.basketTop;
        const areaH = (trayTop - Layout.basketBottomGap) - areaTop;
        const cell = Math.floor(Math.min(
            Layout.basketCellMax,
            (contentW - (cols - 1) * Layout.basketGap) / cols,
            (areaH - (rows - 1) * Layout.basketGap) / rows,
        ));
        const gridH = rows * cell + (rows - 1) * Layout.basketGap;
        const gridTop = areaTop + (areaH - gridH) / 2;

        const basketSlots = [];
        for (let i = 0; i < cfg.itemCount; i++) {
            const row = Math.floor(i / cols);
            const col = i % cols;
            const inRow = Math.min(cols, cfg.itemCount - row * cols);
            const rowW = inRow * cell + (inRow - 1) * Layout.basketGap;
            basketSlots.push({
                x: width / 2 - rowW / 2 + cell / 2 + col * (cell + Layout.basketGap),
                y: gridTop + cell / 2 + row * (cell + Layout.basketGap),
            });
        }

        this.layout = {
            contentW,
            trayTop,
            trayH,
            trayItem,
            traySlots,
            basketCell: cell,
            basketSlots,
        };
    }

    // =======================================================================
    // STATIC UI
    // =======================================================================

    createBackground() {
        const { width, height } = this.scale;
        const bg = this.add.graphics();
        bg.fillGradientStyle(Colors.backgroundTop, Colors.backgroundTop, Colors.backgroundBottom, Colors.backgroundBottom, 1);
        bg.fillRect(0, 0, width, height);
        bg.setDepth(Depth.background);
    }

    createStatusPanel() {
        const w = this.layout.contentW;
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

    setStatus(text, fillColor) {
        const { w, h } = this.statusSize;
        this.drawPaper(this.statusBg, w, h, { fill: fillColor, shadow: 8 });

        this.statusText.setScale(1);
        this.statusText.setText(text);
        const maxW = w - 60;
        if (this.statusText.width > maxW) {
            this.statusText.setScale(maxW / this.statusText.width);
        }

        this.tweens.killTweensOf(this.statusContainer);
        this.statusContainer.setScale(1.04);
        this.tweens.add({ targets: this.statusContainer, scale: 1, duration: 180, ease: 'Sine.easeOut' });
    }

    createContainerBadge() {
        const cx = this.scale.width / 2;

        // Name label sits behind the icon circle, peeking out underneath (as in the prototype).
        this.badgeLabel = this.add.container(cx, Layout.labelY).setDepth(Depth.panel);
        this.badgeLabelBg = this.add.graphics();
        this.badgeLabelText = createThaiText(this, 0, 6, '', {
            fontSize: '38px',
            fontStyle: 'bold',
            color: Colors.text,
        }, { origin: 0.5 });
        this.badgeLabel.add([this.badgeLabelBg, this.badgeLabelText]);

        this.badge = this.add.container(cx, Layout.badgeY).setDepth(Depth.badge);
        const circle = this.add.graphics();
        circle.fillStyle(Colors.paperShadow, 1);
        circle.fillCircle(0, 6, Layout.badgeRadius);
        circle.fillStyle(Colors.paper, 1);
        circle.fillCircle(0, 0, Layout.badgeRadius);
        circle.lineStyle(8, Colors.paperStroke, 1);
        circle.strokeCircle(0, 0, Layout.badgeRadius);
        this.badgeIcon = this.add.text(0, 0, '', {
            fontFamily: EMOJI_FONT,
            fontSize: '88px',
            padding: { top: 10, bottom: 10 },
        }).setOrigin(0.5);
        this.badge.add([circle, this.badgeIcon]);
    }

    updateContainerBadge(category) {
        this.badgeIcon.setText(category.icon);
        this.badgeLabelText.setText(category.name);

        const w = this.badgeLabelText.width + 90;
        const h = Layout.labelH;
        this.badgeLabelBg.clear();
        this.badgeLabelBg.fillStyle(Colors.paper, 1);
        this.badgeLabelBg.fillRoundedRect(-w / 2, -h / 2, w, h, h / 2);
        this.badgeLabelBg.lineStyle(5, Colors.paperStroke, 1);
        this.badgeLabelBg.strokeRoundedRect(-w / 2, -h / 2, w, h, h / 2);
    }

    createTrayPanel() {
        const { contentW, trayTop, trayH } = this.layout;

        this.trayPanel = this.add.container(this.scale.width / 2, trayTop + trayH / 2).setDepth(Depth.tray);
        const bg = this.add.graphics();
        this.drawPaper(bg, contentW, trayH, { fill: Colors.trayFill, shadow: 10, radius: 40 });

        const header = createThaiText(this, 0, -trayH / 2 + Layout.trayPadding + Layout.trayHeader / 2, GameplayText.guessHint, {
            fontSize: '36px',
            fontStyle: 'bold',
            color: Colors.subText,
        }, { origin: 0.5 });

        this.trayPanel.add([bg, header]);
        this.trayPanel.setVisible(false);
    }

    setTrayVisible(visible) {
        this.trayPanel.setVisible(visible);
        this.trayViews.forEach((view) => view.container.setVisible(visible));
    }

    createActionButton() {
        const w = Layout.buttonW;
        const h = Layout.buttonH;

        // Outer container carries the "ready" pulse; the inner face carries the press shrink,
        // so the two scale tweens never fight each other.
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

        // Same press feedback as the start panel button (:active → scale 0.95).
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

    /**
     * Paints the start-panel button (.result-btn-home--start) onto a canvas texture: white rounded
     * border (same corner radius as the CSS), green top-to-bottom gradient, darker band along the bottom edge (the CSS inset
     * shadow) and a soft drop shadow. Graphics can't fill a rounded shape with a gradient, the
     * 2D canvas API can.
     */
    createActionButtonTexture() {
        const key = 'missing-item-action-button';
        if (this.textures.exists(key)) {
            return key;
        }

        const w = Layout.buttonW;
        const h = Layout.buttonH;
        const pad = 40; // room for the drop shadow
        const border = Layout.buttonBorder;
        const inset = Layout.buttonInnerShadow;
        const style = Colors.actionButton;

        const texture = this.textures.createCanvas(key, w + pad * 2, h + pad * 2);
        const ctx = texture.getContext();

        // Rounded-rect path drawn with arcTo (CanvasRenderingContext2D.roundRect is missing on
        // older WebViews). As in CSS, the inner face's radius is the outer radius minus the border.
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

        // White border + drop shadow (box-shadow: 0 10px 20px rgba(0,0,0,.15))
        ctx.save();
        ctx.shadowColor = style.dropShadow;
        ctx.shadowBlur = 22;
        ctx.shadowOffsetY = 11;
        ctx.fillStyle = style.border;
        roundedRect(pad, pad, w, h, outerRadius);
        ctx.fill();
        ctx.restore();

        // Inner face: dark band at the bottom (inset 0 -10px 0 0), gradient above it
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

    showActionButton(label, onClick, { pulse = false } = {}) {
        this.actionButtonLabel.setText(label);
        this.actionButtonHandler = onClick;
        this.actionButton.setVisible(true);
        this.actionButton.setScale(1);
        this.tweens.killTweensOf(this.actionButtonFace);
        this.actionButtonFace.setScale(1);
        if (this.actionButton.input) {
            this.actionButton.input.enabled = true;
        }

        this.tweens.killTweensOf(this.actionButton);
        if (pulse) {
            this.tweens.add({
                targets: this.actionButton,
                scale: 1.04,
                duration: 700,
                yoyo: true,
                repeat: -1,
                ease: 'Sine.easeInOut',
            });
        }
    }

    hideActionButton() {
        this.actionButtonHandler = null;
        this.tweens.killTweensOf(this.actionButton);
        this.actionButton.setVisible(false);
        if (this.actionButton.input) {
            this.actionButton.input.enabled = false;
        }
    }

    // =======================================================================
    // CONTAINER SLOTS
    // =======================================================================

    createSlotViews() {
        const size = this.layout.basketCell;

        this.slotViews = this.layout.basketSlots.map((pos, index) => {
            const container = this.add.container(pos.x, pos.y).setDepth(Depth.basket);
            const bg = this.add.graphics();
            const content = this.add.container(0, 0);
            container.add([bg, content]);

            return { index, x: pos.x, y: pos.y, size, container, bg, content, item: null, revealed: false };
        });
    }

    setSlotItem(view, item, { revealed = false, pop = false } = {}) {
        this.tweens.killTweensOf(view.content);
        view.content.removeAll(true);
        view.content.setScale(1).setAlpha(1);
        view.item = item;
        view.revealed = revealed;

        if (item) {
            view.content.add(this.createItemContent(item, view.size));
        } else {
            view.content.add(this.createEmptySlotContent(view.size));
        }

        this.drawSlot(view, item ? 'filled' : 'empty');

        if (pop) {
            view.container.setScale(0.8);
            this.tweens.add({ targets: view.container, scale: revealed ? 1.05 : 1, duration: 260, ease: 'Back.easeOut' });
        } else {
            view.container.setScale(1);
        }
    }

    drawSlot(view, state) {
        const s = view.size;
        const g = view.bg;

        if (state === 'empty' || state === 'hover') {
            const hover = state === 'hover';
            g.clear();
            g.fillStyle(hover ? Colors.slotHoverFill : Colors.slotFill, 1);
            g.fillRoundedRect(-s / 2, -s / 2, s, s, Layout.cardRadius);
            g.lineStyle(6, hover ? Colors.slotHoverStroke : Colors.slotStroke, 1);
            g.strokeRoundedRect(-s / 2, -s / 2, s, s, Layout.cardRadius);
            view.container.setScale(hover ? 1.05 : 1);
            return;
        }

        this.drawPaper(g, s, s, { fill: Colors.paper, shadow: 10 });
        if (view.revealed) {
            const ring = 10;
            g.lineStyle(ring, Colors.revealRing, 1);
            g.strokeRoundedRect(-s / 2 - ring, -s / 2 - ring, s + ring * 2, s + ring * 2, Layout.cardRadius + ring);
        }
    }

    registerSlotDropZone(view) {
        const zone = this.add.zone(view.x, view.y, view.size, view.size);
        this.dropZones.push(zone);

        this.dragDrop.registerDropZone({
            zone,
            id: `slot-${view.index}`,
            accepts: () => this.phase === Phase.GUESS && this.displaySlots[view.index] === null,
            onDrop: ({ data }) => this.handleDrop(view, data.trayView),
            onDragEnter: () => this.drawSlot(view, 'hover'),
            onDragLeave: () => this.drawSlot(view, 'empty'),
        });
    }

    resetSlotHover() {
        this.slotViews.forEach((view) => {
            if (!view.item) {
                this.drawSlot(view, 'empty');
            }
        });
    }

    // =======================================================================
    // TRAY
    // =======================================================================

    createTrayItems() {
        const { traySize, itemCount } = this.levelConfig;
        const decoys = shuffle(
            this.currentCategory.items.filter((item) => !this.originalBasket.includes(item)),
        ).slice(0, traySize - itemCount);
        const trayItems = shuffle([...this.missingItems, ...decoys]);
        const size = this.layout.trayItem;

        this.trayViews = trayItems.map((item, index) => {
            const pos = this.layout.traySlots[index];
            const container = this.add.container(pos.x, pos.y).setDepth(Depth.trayItem);
            const bg = this.add.graphics();
            container.add([bg, this.createItemContent(item, size)]);

            const view = { item, container, bg, size, used: false };
            this.drawTrayItemBg(view, Colors.paper);

            this.dragDrop.registerDraggable({
                handle: container,
                target: container,
                data: { trayView: view },
                returnOnMiss: true,
                snapOnDrop: false,
                interactiveConfig: {
                    hitArea: new Phaser.Geom.Rectangle(-size / 2, -size / 2, size, size),
                    hitAreaCallback: Phaser.Geom.Rectangle.Contains,
                    draggable: true,
                    useHandCursor: true,
                },
                onDragStart: () => {
                    container.setDepth(Depth.dragging);
                    container.setScale(1.08);
                },
                onDragEnd: () => {
                    container.setDepth(Depth.trayItem);
                    container.setScale(1);
                    this.resetSlotHover();
                },
            });

            return view;
        });
    }

    drawTrayItemBg(view, fill) {
        this.drawPaper(view.bg, view.size, view.size, { fill, shadow: 8, radius: 28, strokeWidth: 5 });
    }

    markTrayItemUsed(view) {
        // The dropped card goes straight back to its tray spot, greyed out — the item now
        // shows in the container slot instead.
        view.used = true;
        this.tweens.killTweensOf(view.container);

        const home = this.layout.traySlots[this.trayViews.indexOf(view)];
        view.container.setPosition(home.x, home.y).setAngle(0).setScale(1);
        view.container.setAlpha(0.45);
        this.drawTrayItemBg(view, Colors.trayItemUsed);
        this.input.setDraggable(view.container, false);
    }

    setTrayDraggable(enabled) {
        this.trayViews.forEach((view) => {
            if (!view.used && view.container.input) {
                this.input.setDraggable(view.container, enabled);
            }
        });
    }

    // =======================================================================
    // DRAWING HELPERS
    // =======================================================================

    createItemContent(item, size) {
        const content = this.add.container(0, 0);

        const icon = this.add.text(0, -size * 0.1, item.icon, {
            fontFamily: EMOJI_FONT,
            fontSize: `${Math.round(size * 0.42)}px`,
            padding: { top: 8, bottom: 8 },
        }).setOrigin(0.5);

        const name = createThaiText(this, 0, size * 0.3, item.name, {
            fontSize: `${Math.max(24, Math.round(size * 0.13))}px`,
            fontStyle: 'bold',
            color: Colors.text,
        }, { origin: 0.5 });

        const maxW = size - 24;
        if (name.width > maxW) {
            name.setScale(maxW / name.width);
        }

        content.add([icon, name]);
        return content;
    }

    createEmptySlotContent(size) {
        const content = this.add.container(0, 0);

        const mark = createThaiText(this, 0, -size * 0.08, '?', {
            fontSize: `${Math.round(size * 0.36)}px`,
            fontStyle: 'bold',
            color: Colors.slotText,
        }, { origin: 0.5 });

        const label = createThaiText(this, 0, size * 0.3, GameplayText.emptySlot, {
            fontSize: `${Math.max(22, Math.round(size * 0.11))}px`,
            fontStyle: 'bold',
            color: Colors.slotText,
        }, { origin: 0.5 });

        content.add([mark, label]);
        return content;
    }

    /** Paper-style rounded card centred on (0, 0): flat drop shadow, fill and outline. */
    drawPaper(g, w, h, { fill, stroke = Colors.paperStroke, strokeWidth = 6, radius = Layout.cardRadius, shadow = 10 } = {}) {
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
