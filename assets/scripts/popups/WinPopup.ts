import { _decorator, BlockInputEvents, Button, Color, Graphics, Label, Node, Sprite, UITransform } from 'cc';
import { AssetsManager } from '../core/AssetsManager';
import { AudioManager } from '../core/AudioManager';
import { ConfigLoader } from '../core/ConfigLoader';
import { EventManager, GameEvent } from '../core/EventManager';
import { BaseComp } from '../ui/BaseComp';

const { ccclass } = _decorator;

/**
 * 胜利结算弹窗（1:1 绑定 popup/WinPopup.prefab）
 */
@ccclass('WinPopup')
export class WinPopup extends BaseComp {
    private _level = 1;

    public override onAdded(params?: { level: number; stars: number; elapsed: number; bg?: string | number }): void {
        if (!this.node.getComponent(BlockInputEvents)) {
            this.node.addComponent(BlockInputEvents);
        }
        if (!this.node.getChildByName('ndBackdrop')) {
            const bg = new Node('ndBackdrop');
            bg.addComponent(UITransform).setContentSize(900, 1800);
            const g = bg.addComponent(Graphics);
            g.fillColor = new Color(0, 0, 0, 150);
            g.rect(-450, -900, 900, 1800);
            g.fill();
            this.node.insertChild(bg, 0);
        }

        this._level = params?.level || 1;
        const stars = params?.stars || 3;
        const elapsed = params?.elapsed || 0;

        const labTime = this.node.getChildByPath('imgBg/labTime')?.getComponent(Label);
        if (labTime) {
            const m = String(Math.floor(elapsed / 60)).padStart(2, '0');
            const s = String(elapsed % 60).padStart(2, '0');
            labTime.string = `${m}:${s}`;
        }

        const energyAct = this.node.getChildByPath('imgBg/ndEnergyAct');
        if (energyAct) energyAct.active = false;

        for (let i = 1; i <= 3; i++) {
            const starNode = this.node.getChildByPath(`imgBg/ndStar/imgStar${i}`);
            if (starNode) starNode.active = i <= stars;
        }

        const bgId = params?.bg || ConfigLoader.getLevelSummary(this._level)?.bg || this._level;
        void this.loadCompletedRoomPreview(bgId);

        const heart = this.node.getChildByPath('imgBg/btnNext/img');
        if (heart) heart.active = false;
        const next = this.node.getChildByPath('imgBg/btnNext/next')?.getComponent(Label);
        if (next) {
            next.string = '再玩一次';
            next.node.setPosition(0, next.node.position.y, next.node.position.z);
        }
        this.bindClick('imgBg/btnNext', this.onClickNextLevel);
        this.bindClick('imgBg/btnExit', this.onClickNextLevel);
    }

    private async loadCompletedRoomPreview(bgId: string | number): Promise<void> {
        const imgMapNode = this.node.getChildByPath('imgBg/imgMapBg/imgMap');
        const imgMapSp = imgMapNode?.getComponent(Sprite);
        if (!imgMapSp) return;

        for (const [bundle, path] of [
            ['assets_level', `texture/gamebg/${bgId}`],
            ['assets_bundle', `texture/bg/bg_${bgId}`],
            ['resources', 'texture/bg_start1'],
        ] as const) {
            try {
                const sf = await AssetsManager.instance.loadSpriteFrame(bundle, path);
                if (!this.isValid || !imgMapSp.isValid) return;
                imgMapSp.type = Sprite.Type.SIMPLE;
                imgMapSp.sizeMode = Sprite.SizeMode.CUSTOM;
                imgMapSp.spriteFrame = sf;

                const frameTf = this.node.getChildByPath('imgBg/imgMapBg')?.getComponent(UITransform);
                const boxW = frameTf?.contentSize.width || 489;
                const boxH = frameTf?.contentSize.height || 530;
                const w = sf.rect.width || sf.originalSize.width || boxW;
                const h = sf.rect.height || sf.originalSize.height || boxH;
                const scale = Math.max(boxW / Math.max(w, 1), boxH / Math.max(h, 1));
                const mapTf = imgMapSp.getComponent(UITransform);
                if (mapTf) {
                    mapTf.setContentSize(w * scale, h * scale);
                }
                imgMapSp.node.setScale(1, 1, 1);
                break;
            } catch {
                // try next
            }
        }
    }

    private bindClick(path: string, handler: () => void): void {
        const n = this.node.getChildByPath(path);
        if (!n) return;
        const btn = n.getComponent(Button);
        if (btn) n.on(Button.EventType.CLICK, handler, this);
        else n.on(Node.EventType.TOUCH_END, handler, this);
    }

    public onClickNextLevel(): void {
        void AudioManager.instance.playEffect('sound/clickButton');
        this.closeSelf();
        EventManager.instance.emit(GameEvent.LEVEL_RESTART);
    }
}
