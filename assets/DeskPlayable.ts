import {
    _decorator, Color, Component, Graphics, Label, Node, ResolutionPolicy,
    Tween, tween, UITransform, Vec3, view,
} from 'cc';

const { ccclass } = _decorator;
const ink = '#272B24';
const cream = '#FFF5DD';
const types = ['mug', 'book', 'plant', 'mail', 'clock', 'bottle'] as const;
type Item = typeof types[number];
const names: Record<Item, string> = {
    mug: '水杯', book: '笔记本', plant: '盆栽', mail: '信封', clock: '闹钟', bottle: '水壶',
};
const orders: Item[] = ['mug', 'book'];
const targets = 4;
const capacity = 4;
const layout: [Item, number, number, number][] = [
    ['mail', -207, 234, 18], ['mug', -66, 248, -12], ['plant', 77, 225, 10], ['book', 213, 247, -15],
    ['book', -216, 78, 12], ['clock', -75, 70, -17], ['mug', 67, 76, 11], ['bottle', 214, 73, -12],
    ['mug', -203, -90, 13], ['plant', -63, -104, -12], ['mail', 73, -82, 12], ['book', 217, -97, 17],
    ['bottle', -219, -255, -14], ['book', -78, -262, 9], ['clock', 78, -250, 16], ['mug', 215, -254, -16],
];

@ccclass('DeskPlayable')
export class DeskPlayable extends Component {
    private round!: Node;
    private hud!: Node;
    private hint!: Label;
    private marker?: Node;
    private index = 0;
    private count = 0;
    private tray: Item[] = [];
    private busy = false;

    protected start(): void {
        view.setDesignResolutionSize(720, 1560, ResolutionPolicy.SHOW_ALL);
        this.reset();
    }

    private reset(): void {
        if (this.round) {
            this.round.active = false;
            this.round.destroy();
        }
        this.marker = undefined;
        this.index = this.count = 0;
        this.tray = [];
        this.busy = false;
        this.round = this.place(this.node, '试玩关', 0, 0);
        this.panel(this.round, 0, 0, 720, 1560, 0, '#284037');
        this.panel(this.round, 0, 26, 666, 714, 56, '#1D3029');
        this.panel(this.round, 0, 38, 650, 706, 52, '#C48150');
        this.panel(this.round, 0, 38, 620, 677, 39, '#E3AA72');
        for (const y of [-216, -49, 119, 286]) {
            this.panel(this.round, 0, y, 564, 3, 1, '#D79B63');
        }
        this.label(this.round, '桌面整理', -112, 672, 65, cream, true);
        this.hint = this.label(this.round, '先点一下亮起的水杯', 0, 435, 32, cream);
        const board = this.place(this.round, '物品', 0, 32);
        layout.forEach(([item, x, y, angle], index) => {
            if (index === 1) {
                this.marker = this.place(board, '首次点击提示', x, y);
                this.panel(this.marker, 0, 0, 130, 126, 35, '#FFE296');
                tween(this.marker).repeatForever(tween<Node>().to(0.54, { scale: new Vec3(1.08, 1.08, 1) })
                    .to(0.54, { scale: new Vec3(0.98, 0.98, 1) })).start();
            }
            const tile = this.icon(board, item, x, y, 1.08);
            tile.angle = angle;
            tile.on(Node.EventType.TOUCH_END, () => this.collect(tile, item));
        });
        this.hud = this.place(this.round, '订单和暂存', 0, 0);
        this.drawHud();
    }

    private collect(tile: Node, item: Item): void {
        if (this.busy || this.index >= orders.length) return;
        this.busy = true;
        if (this.marker) {
            Tween.stopAllByTarget(this.marker);
            this.marker.destroy();
            this.marker = undefined;
        }
        const matches = item === orders[this.index];
        const x = matches ? this.orderX(this.count) : this.trayX(this.tray.length);
        const y = matches ? 551 : -531;
        tile.active = false;
        const moving = this.icon(this.round, item, tile.position.x, tile.position.y + 32, 1.08);
        moving.angle = tile.angle;
        tween(moving).to(0.22, {
            position: new Vec3(x, y, 0), angle: 0, scale: new Vec3(0.56, 0.56, 1),
        }, { easing: 'quadOut' }).call(() => {
            moving.destroy();
            if (matches) this.count += 1;
            else this.tray.push(item);
            if (this.count === targets) {
                this.index += 1;
                this.count = 0;
                this.tray = this.tray.filter((stored) => {
                    if (stored !== orders[this.index]) return true;
                    this.count += 1;
                    return false;
                });
                if (this.count === targets) this.index += 1;
            }
            this.drawHud();
            if (this.index === orders.length) this.finish(true);
            else if (this.tray.length === capacity) this.finish(false);
            else {
                this.hint.string = matches ? `找到 ${names[orders[this.index]]}，放进订单` : '暂存篮还能放 ' + (capacity - this.tray.length) + ' 件';
                this.busy = false;
            }
        }).start();
    }

    private drawHud(): void {
        for (const child of [...this.hud.children]) {
            child.removeFromParent();
            child.destroy();
        }
        this.panel(this.hud, 0, 551, 642, 142, 36, cream);
        if (this.index < orders.length) {
            this.label(this.hud, `收集${names[orders[this.index]]}`, -197, 570, 35, ink, true);
            this.label(this.hud, `订单 ${this.index + 1} / ${orders.length}`, -197, 523, 26, '#685444');
            for (let i = 0; i < targets; i++) {
                const filled = i < this.count;
                this.panel(this.hud, this.orderX(i), 551, 77, 77, 23, filled ? '#F4CA75' : '#ECD7AE');
                this.icon(this.hud, orders[this.index], this.orderX(i), 551, 0.54, filled ? 1 : 0.34);
            }
        } else {
            this.label(this.hud, '两张订单已完成', 0, 551, 42, ink, true);
        }
        this.label(this.hud, '暂存篮', -226, -429, 34, cream, true);
        this.label(this.hud, `${this.tray.length} / ${capacity}`, 237, -429, 27, cream);
        this.panel(this.hud, 0, -531, 642, 138, 33, '#152E26');
        for (let i = 0; i < capacity; i++) {
            const x = this.trayX(i);
            this.panel(this.hud, x, -531, 126, 97, 25, '#3F5A4D');
            const item = this.tray[i];
            if (item) this.icon(this.hud, item, x, -531, 0.72);
        }
    }

    private finish(win: boolean): void {
        const card = this.place(this.round, '结算', 0, 0);
        this.panel(card, 0, 0, 720, 1560, 0, '#152B23E8');
        this.panel(card, 0, -9, 606, 562, 50, '#162E26');
        this.panel(card, 0, 10, 606, 562, 50, cream);
        this.panel(card, 0, 169, 136, 136, 36, '#F4CA75');
        this.icon(card, win ? 'plant' : 'mail', 0, 168, 1.15);
        this.label(card, win ? '整理完成！' : '暂存篮满啦', 0, 47, 54, ink, true);
        this.label(card, win ? '成功收齐两张订单' : '先收订单需要的物品', 0, -32, 32, '#685444');
        const button = this.place(card, '再玩一次', 0, -162, 444, 101);
        this.panel(button, 0, 0, 444, 101, 30, '#2E5C47');
        this.label(button, '再玩一次', 0, 0, 40, cream, true);
        button.on(Node.EventType.TOUCH_END, () => this.reset());
    }

    private orderX(slot: number): number { return -25 + slot * 92; }
    private trayX(slot: number): number { return (slot - 1.5) * 146; }

    private place(parent: Node, name: string, x: number, y: number, w = 1, h = 1): Node {
        const node = new Node(name);
        node.layer = this.node.layer;
        node.parent = parent;
        node.setPosition(x, y, 0);
        node.addComponent(UITransform).setContentSize(w, h);
        return node;
    }

    private label(parent: Node, text: string, x: number, y: number, size: number, color: string, bold = false): Label {
        const label = this.place(parent, text, x, y).addComponent(Label);
        label.string = text;
        label.fontFamily = 'system-ui, sans-serif';
        label.fontSize = size;
        label.lineHeight = size + 8;
        label.color = new Color().fromHEX(color);
        label.isBold = bold;
        return label;
    }

    private panel(parent: Node, x: number, y: number, w: number, h: number, radius: number, hex: string): void {
        const g = this.place(parent, '形状', x, y).addComponent(Graphics);
        g.fillColor = new Color().fromHEX(hex);
        g.roundRect(-w / 2, -h / 2, w, h, radius);
        g.fill();
    }

    private icon(parent: Node, item: Item, x: number, y: number, scale: number, alpha = 1): Node {
        const node = this.place(parent, names[item], x, y, 114, 104);
        node.setScale(scale, scale, 1);
        const g = node.addComponent(Graphics);
        const color = (hex: string): void => {
            const fill = new Color().fromHEX(hex);
            fill.a = Math.round(alpha * 255);
            g.fillColor = fill;
        };
        const rect = (x: number, y: number, w: number, h: number, r: number, hex: string): void => {
            color(hex); g.roundRect(x, y, w, h, r); g.fill();
        };
        const oval = (x: number, y: number, w: number, h: number, hex: string): void => {
            color(hex); g.ellipse(x, y, w, h); g.fill();
        };
        const cut = (points: number[], hex: string): void => {
            color(hex);
            g.moveTo(points[0], points[1]);
            for (let i = 2; i < points.length; i += 2) g.lineTo(points[i], points[i + 1]);
            g.close();
            g.fill();
        };
        switch (item) {
            case 'mug':
                oval(32, -1, 21, 22, '#A9403A');
                oval(33, 0, 11, 12, '#E3AA72');
                rect(-43, -36, 78, 77, 23, '#A9403A');
                rect(-43, -25, 73, 66, 20, '#F47F64');
                oval(-7, 31, 35, 11, '#FFAA86');
                oval(-7, 32, 26, 6, '#804036');
                rect(-27, -14, 9, 30, 4, '#FFAD85');
                break;
            case 'book':
                rect(-44, -43, 83, 79, 9, '#293F69');
                rect(-40, -36, 79, 74, 8, '#FCDBA2');
                rect(-45, -28, 87, 70, 9, '#597BBB');
                rect(-45, -28, 14, 70, 6, '#354C7D');
                rect(-20, 0, 44, 22, 4, '#F9EDCD');
                rect(-13, 9, 31, 3, 1, '#8DA1C7');
                break;
            case 'plant':
                rect(-4, -8, 8, 58, 3, '#376444');
                oval(-18, 31, 20, 12, '#638E49');
                oval(21, 22, 23, 13, '#407851');
                oval(9, 45, 12, 17, '#77A652');
                cut([-34, -5, 34, -5, 24, -41, -23, -41], '#B65135');
                rect(-41, -12, 82, 19, 5, '#DA754F');
                rect(-12, -32, 24, 6, 3, '#DA754F');
                break;
            case 'mail':
                rect(-49, -34, 97, 67, 11, '#9E6136');
                rect(-49, -28, 97, 65, 10, '#FFE1A1');
                cut([-47, 27, 0, -13, 46, 27], '#EDBD78');
                oval(1, -10, 10, 10, '#BA564A');
                break;
            case 'clock':
                rect(-29, -46, 12, 22, 4, '#754640');
                rect(17, -46, 12, 22, 4, '#754640');
                oval(-30, 32, 16, 11, '#9C514E');
                oval(30, 32, 16, 11, '#9C514E');
                oval(0, -4, 41, 40, '#B96A72');
                oval(0, -4, 30, 29, '#FFF1D1');
                rect(-3, -5, 6, 21, 2, '#654842');
                rect(0, -8, 15, 6, 2, '#654842');
                break;
            case 'bottle':
                rect(-16, 19, 32, 27, 7, '#266E67');
                rect(-28, -44, 56, 77, 15, '#377C72');
                rect(-28, -21, 56, 37, 5, '#8DC3A5');
                rect(-17, 37, 34, 12, 4, '#184F4C');
                rect(-15, -14, 6, 21, 3, '#C1E3C4');
                break;
        }
        return node;
    }
}
