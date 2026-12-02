import Phaser from 'phaser';
import { EventBus } from '../../../core/EventBus.js';
import { StartMenuPanel } from '../../../ui/start-menu-panel.js';
import SessionStorageManager from '../../../core/session-storage-manager.js';
import { LevelConfig, StartMenuSetting } from '../constants.js';

export default class StartMenuScene extends Phaser.Scene {
    constructor() {
        super('missing-item-start-menu-scene');
    }

    create() {
        // Register Audio
        const sounds = {
            'correct': { src: ['assets/audio/common/sfx/Correct.mp3'] },
            'wrong': { src: ['assets/audio/common/sfx/Wrong.wav'] },
            'endgame': { src: ['assets/audio/common/sfx/EndGame.mp3'] },
        };
        EventBus.emit('audio:register', 'missing-item', sounds);

        // No game-specific BGM for missing-item yet
        EventBus.emit('audio:bgm-stop');

        // Hide the top bar HUD while in the menu
        EventBus.emit('minigame:hide-hud');

        // Difficulty is chosen before entering the game (hub / daily preset) and read here
        const level = this.resolveSelectedLevel();

        const uiRoot = document.getElementById('ui-root');
        if (uiRoot) {
            this.startMenuPanel = new StartMenuPanel(uiRoot, {
                title: StartMenuSetting.title,
                description: StartMenuSetting.description,
                instructions: StartMenuSetting.instructions,
                level,
                levelDetail: StartMenuSetting.levelDetailTemplate(level),
                panelBorderColor: StartMenuSetting.panelBorderColor,
                panelHeaderColor: StartMenuSetting.panelHeaderColor,
                primaryFontColor: StartMenuSetting.primaryFontColor,
                secondaryFontColor: StartMenuSetting.secondaryFontColor,
                titleFontSize: StartMenuSetting.titleFontSize,
                coverImage: StartMenuSetting.coverImage,
            });
            this.startMenuPanel.render();
        }

        const handleStartGame = () => {
            this.scene.start('missing-item-gameplay-scene', { level });
        };
        EventBus.on('startmenu:start-game', handleStartGame);

        // Clean up DOM elements and listeners when transitioning away
        this.events.once('shutdown', () => {
            EventBus.off('startmenu:start-game', handleStartGame);
            this.startMenuPanel?.destroy();
        });
    }

    resolveSelectedLevel() {
        const levelString = SessionStorageManager.get('selected_game_level', '1');
        let level = parseInt(levelString, 10);

        if (Number.isNaN(level)) {
            if (levelString === 'easy') level = 1;
            else if (levelString === 'medium' || levelString === 'normal') level = 2;
            else if (levelString === 'hard') level = 3;
            else level = StartMenuSetting.defaultLevel;
        }

        return LevelConfig[level] ? level : StartMenuSetting.defaultLevel;
    }
}
