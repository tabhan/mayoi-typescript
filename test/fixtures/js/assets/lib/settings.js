const helper = {
    getRate: function() { return 0; }
};

/**
 * Settings of the shop.
 */
const settings = {
    defaults: { rate: 1 },

    getRate: function(name) {
        return helper.getRate(name) || this.defaults.rate;
    }
};

export function rate() {
    return settings.getRate('default');
}

export default settings;
