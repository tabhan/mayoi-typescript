define([
    './lib/greet', // the greeting
    'text!./lib/menu.js',
    'widget-kit',
    'missing/module'
], function(greet, menuText, kit) {
    'use strict';

    var menu = require('./lib/menu');
    return {greet: greet, menu: menu, kit: kit, text: menuText};
});
