import routing from 'routing';
import __ from 'orotranslation/js/translator';

export default {
  link: routing.generate("acme_shop_list", {page: 2}),
  title: __(`acme.trans.shared.title`),
  note: __('acme.trans.js.hello') + routing.generate('acme_missing'),
  skip: other.generate('acme_shop_list')
};
