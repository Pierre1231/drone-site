(function () {
    "use strict";

    // 新机型或相机装配页上线时，在 PROJECTS 里追加一条即可。
    // 占位卡片会自动让位：占位数量 = RESERVED_SLOTS - 已上线项目数，最少为 0。
    var RESERVED_SLOTS = 6;

    var PROJECTS = [
        {
            name: "WRJ-LJJ",
            model: "防护圈四轴",
            desc: "全防护圈四轴装配：碳纤维机架、铜柱堆叠、树莓派 5 上位机、RealSense D435 视觉与 PX4 飞控走线。",
            href: "./ljj.html",
            image: "./assets/cards/ljj.jpg",
            tags: ["树莓派 5", "RealSense D435", "PX4"]
        },
        {
            name: "Crazyflie 2.1",
            model: "微型四轴教学机",
            desc: "Bitcraze 官方公开模型的本地三维装配，支持点击零件特写、插拔练习与逐步走线演示。",
            href: "./crazyflie.html",
            image: "./assets/cards/crazyflie.jpg",
            tags: ["STM32F405", "nRF51822", "7mm 空心杯"]
        }
    ];

    var grid = document.getElementById("home-grid");
    var count = document.getElementById("home-count");

    PROJECTS.forEach(function (project) {
        var card = document.createElement("a");
        card.className = "home-card";
        card.href = project.href;
        card.innerHTML =
            '<div class="home-card-thumb"><img src="' + project.image + '" alt="' + project.name + ' 整机渲染图" loading="lazy"></div>' +
            '<div class="home-card-body">' +
                '<h2 class="home-card-title">' + project.name + '<small>' + project.model + "</small></h2>" +
                '<p class="home-card-desc">' + project.desc + "</p>" +
                '<div class="home-card-tags">' + project.tags.map(function (tag) { return "<span>" + tag + "</span>"; }).join("") + "</div>" +
                '<span class="home-card-cta">进入装配 →</span>' +
            "</div>";
        grid.appendChild(card);
    });

    var reserved = Math.max(0, RESERVED_SLOTS - PROJECTS.length);
    for (var i = 0; i < reserved; i++) {
        var slot = document.createElement("div");
        slot.className = "home-card placeholder";
        slot.setAttribute("aria-label", "预留位：后续新增的相机或机型装配项目");
        slot.innerHTML =
            '<div class="home-card-placeholder-inner">' +
                '<span class="plus" aria-hidden="true">＋</span>' +
                "<strong>预留位</strong>" +
                "<span>新机型 / 相机装配</span>" +
            "</div>";
        grid.appendChild(slot);
    }

    count.textContent = PROJECTS.length + " 个项目 · " + reserved + " 个预留位";
})();
