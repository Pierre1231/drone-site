(function () {
    "use strict";

    var PROJECTS = [
        {
            name: "WRJ-LJJ",
            model: "防护圈四轴",
            href: "./ljj.html",
            image: "./assets/cards/ljj.jpg"
        },
        {
            name: "Crazyflie 2.1",
            model: "微型四轴教学机",
            href: "./crazyflie.html",
            image: "./assets/cards/crazyflie.jpg"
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
                '<span class="home-card-number">0' + (PROJECTS.indexOf(project) + 1) + "</span>" +
                '<h2 class="home-card-title">' + project.name + "</h2>" +
                '<p class="home-card-model">' + project.model + "</p>" +
                '<span class="home-card-cta">进入装配 <b>→</b></span>' +
            "</div>";
        grid.appendChild(card);
    });
    count.textContent = PROJECTS.length + " 个项目";
})();
