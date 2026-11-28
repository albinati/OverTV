/* ============================================================
   js/ui/icons.js
   Ícones de traço (SVG, cor = currentColor) no lugar de emojis, que
   variam de fonte para fonte na TV. App.UI.Icons.el('film') -> <span>.
   ============================================================ */
(function (App) {
    'use strict';

    var P = {
        home:     '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
        tv:       '<rect x="2.5" y="6" width="19" height="13" rx="2.5"/><path d="m8 2.5 4 3.5 4-3.5"/>',
        trophy:   '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H4.5v1.5A3.5 3.5 0 0 0 8 11M16 6h3.5v1.5A3.5 3.5 0 0 1 16 11"/><path d="M12 13v4M8.5 21h7M9.5 17h5v4h-5z"/>',
        film:     '<rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M7 3v18M17 3v18M3 8h4M3 12h4M3 16h4M17 8h4M17 12h4M17 16h4"/>',
        series:   '<rect x="2.5" y="7" width="19" height="13" rx="2.5"/><path d="M5.5 4h13M8 1.5h8"/><path d="m10 11 4.5 2.5L10 16z"/>',
        search:   '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
        settings: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
        star:     '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/>',
        clock:    '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
        list:     '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
        play:     '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>'
    };

    App.UI = App.UI || {};
    App.UI.Icons = {
        svg: function (name) {
            return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
                   'stroke-linecap="round" stroke-linejoin="round">' + (P[name] || '') + '</svg>';
        },
        el: function (name, cls) {
            var s = document.createElement('span');
            s.className = 'icon' + (cls ? ' ' + cls : '');
            s.innerHTML = App.UI.Icons.svg(name);
            return s;
        }
    };
})(window.App = window.App || {});
