(function (root) {
  "use strict";
  const themes = [
    { name: "荒野勘探", cost: 2, type: "探索", description: "向未知地带派出勘探队，寻找城市下一处停泊之地。", accent: "#79b9b3", art: "scout", tag: "EXPLORE", flavor: "地图的边缘，并非旅途的终点。" },
    { name: "移动城市", cost: 3, type: "调度", description: "启动城市引擎。越过荒野，将影响力延伸至远方。", accent: "#d5ad6a", art: "city", tag: "RELOCATE", flavor: "钢铁为舟，荒野为海。" },
    { name: "源石脉冲", cost: 1, type: "资源", description: "探测深层矿脉，为下一次拓荒积蓄充足的能源。", accent: "#ac9cda", art: "crystal", tag: "EXTRACT", flavor: "听，岩层之下的心跳。" },
    { name: "铸造工坊", cost: 4, type: "建设", description: "建设工业设施。从第一束炉火开始，铸就城市的未来。", accent: "#d18b6a", art: "forge", tag: "CONSTRUCT", flavor: "每一块钢铁，都有自己的去处。" },
    { name: "信标协议", cost: 2, type: "策略", description: "点亮信号塔，让穿越荒野的队伍找到回家的方向。", accent: "#8baec9", art: "tower", tag: "INFLUENCE", flavor: "只要灯还亮着，我们就不曾迷失。" }
  ];
  root.DemoCards = Array.from({ length: 15 }, (_, i) => ({ ...themes[i % themes.length], id: `demo-${i + 1}`, serial: String(i + 1).padStart(2, "0") }));
})(globalThis);
