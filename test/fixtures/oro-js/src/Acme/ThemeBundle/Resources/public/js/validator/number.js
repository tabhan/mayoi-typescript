import localeSettings from 'acmetheme/js/locale-settings';
import BannerView from 'acmetheme/js/app/views/banner-view';

export default function check() {
    localeSettings.getNumberFormats('decimal');
    return new BannerView();
}
