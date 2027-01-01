/* Стили приложения берутся у него самого, своей копии у страниц SET BUILDER нет. Подключается в <head> до builder.css. */
"use strict";
(() => {
  const add = (node) => document.head.append(document.importNode(node, true));
  const link = (href) => document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href }));
  if (parent !== window) { parent.document.head.querySelectorAll('link[rel="stylesheet"], style').forEach(add); return; }
  // Страница открыта сама по себе: собранное приложение называет свой файл стилей в index.html, Vite отдаёт исходный.
  const r = new XMLHttpRequest(); r.open("GET", "/", false); r.send();
  const links = [...new DOMParser().parseFromString(r.responseText, "text/html").querySelectorAll('link[rel="stylesheet"]')];
  if (links.length) links.forEach((x) => link(x.getAttribute("href"))); else link("/src/styles.css");
})();
