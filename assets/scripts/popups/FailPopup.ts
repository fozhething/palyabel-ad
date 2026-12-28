import { _decorator, Button, Node } from 'cc';
import { AudioManager } from '../core/AudioManager';
import { EventManager, GameEvent } from '../core/EventManager';
import { BaseComp } from '../ui/BaseComp';

const { ccclass } = _decorator;

/**
 * 失败弹窗（1:1 绑定 popup/FailPopup.prefab）
 */
@ccclass('FailPopup')
export class FailPopup extends BaseComp {
    public override onAdded(): void {
        const energyAct = this.node.getChildByPath('imgBg/ndEnergyAct');
        if (energyAct) energyAct.active = false;

        const revive = this.node.getChildByPath('imgBg/ndBtn/btnExtra');
        if (revive) revive.active = false;
        const restart = this.node.getChildByPath('imgBg/ndBtn/btnRestart');
        if (restart) restart.setPosition(0, restart.position.y, restart.position.z);
        const heart = restart?.getChildByName('heart');
        if (heart) heart.active = false;
        const label = restart?.getChildByName('reStart');
        if (label) label.setPosition(0, label.position.y, label.position.z);
        this.bindClick('imgBg/ndBtn/btnRestart', this.onClickRestart);
        this.bindClick('imgBg/btnExit', this.onClickRestart);
    }

    private bindClick(path: string, handler: () => void): void {
        const n = this.node.getChildByPath(path);
        if (!n) return;
        const btn = n.getComponent(Button);
        if (btn) n.on(Button.EventType.CLICK, handler, this);
        else n.on(Node.EventType.TOUCH_END, handler, this);
    }

    public onClickRestart(): void {
        void AudioManager.instance.playEffect('sound/clickButton');
        this.closeSelf();
        EventManager.instance.emit(GameEvent.LEVEL_RESTART);
    }

}
