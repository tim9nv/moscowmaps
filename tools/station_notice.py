"""Одна схема прохода для поездок с Ярославского вокзала."""
import re

NOTICE = ('<p class="zg-note" data-station="yaroslavsky"><b>Ярославский вокзал.</b> '
          'С 15 декабря 2026 года здание закрыто на обновление (до конца 2028 года). Электрички и поезда продолжают ходить; '
          'кассы дальнего следования, камеры хранения и залы ожидания перенесены на Ленинградский и Казанский вокзалы. '
          '<a href="https://i.transport.mos.ru/yaroslavsky-vokzal">Как пройти к поездам</a>.</p>')


def station_notice(page):
    if 'с ярославского вокзала' not in page.lower() or 'data-station="yaroslavsky"' in page:
        return page
    if '<h2>Как добраться</h2>' in page:
        return page.replace('<h2>Как добраться</h2>', '<h2>Как добраться</h2>' + NOTICE, 1)
    if 'class="nc-jumps"' in page:
        return page.replace('<nav class="nc-jumps"', NOTICE + '<nav class="nc-jumps"', 1)
    # В зимнем каталоге примечание относится только к конкретному курорту.
    return re.sub(r'<p class="zw-get">[^\n]*?с Ярославского вокзала[^<]*</p>',
                  lambda m: m[0] + NOTICE, page, count=1)
