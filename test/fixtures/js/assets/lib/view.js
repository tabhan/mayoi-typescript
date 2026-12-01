import Base from './base';

const View = Base.extend({
    render() {
        return this;
    }
}, {
    label(text) {
        return text;
    }
});

export default View;
