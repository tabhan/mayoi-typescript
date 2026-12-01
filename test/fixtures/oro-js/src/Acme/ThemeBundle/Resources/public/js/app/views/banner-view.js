import BannerComponent from 'acmetheme/js/app/components/banner-component';
import slider from 'acme-slider';
import tpl from 'tpl-loader!acmetheme/templates/banner.html';
import helper from './banner-helper';
import routing from 'routing';
import extra from 'acmeextra/js/extra';
import __ from 'orotranslation/js/translator';

export default {
  url: routing.generate('acme_shop_list'),
  title: __('acme.trans.shared.title'),
  hello: _.__('acme.trans.js.hello'),
  plain: 'acme.trans.js.hello',
  grid: 'acme-shop-grid',
  missing: routing.generate('acme_missing'),
  render: function() {}
};
