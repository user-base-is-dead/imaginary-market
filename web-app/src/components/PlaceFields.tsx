import { useEffect, useMemo, useState } from 'react'
import { myCountry, phoneCountries } from '../lib/phone'
import { useLocale } from '../state/locale'
import Select from './Select'
import './PlaceFields.css'

export interface SellerPlace {
  country: string
  region: string
  city: string
}

/** A country's name in the reader's language, from its two-letter code. */
export const countryName = (code: string, language: string) => {
  try {
    return (code && new Intl.DisplayNames([language], { type: 'region' }).of(code)) || code
  } catch {
    return code
  }
}

/** Where the seller is. The country starts as the visitor's own; the state and city are typed. */
export default function PlaceFields({ value, onChange }: { value: SellerPlace; onChange: (next: SellerPlace) => void }) {
  const { t, language } = useLocale()
  const [found, setFound] = useState('')
  useEffect(() => {
    let on = true
    void myCountry().then((c) => on && setFound(c))
    return () => {
      on = false
    }
  }, [])
  useEffect(() => {
    if (found && !value.country) onChange({ ...value, country: found })
    // only when the answer arrives: a country picked meanwhile stays
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found])
  const options = useMemo(
    () => phoneCountries.map((c) => ({ value: c.id, label: countryName(c.id, language), find: countryName(c.id, 'en') + ' ' + c.id })).sort((a, b) => a.label.localeCompare(b.label, language)),
    [language],
  )
  return (
    <fieldset className="place">
      <legend>{t('Where are you?', 'आप कहाँ से हैं?', '你在哪里？')}</legend>
      <div className="place__row">
        <div className="field">
          <span aria-hidden="true">{t('Country', 'देश', '国家/地区')}</span>
          <Select
            sheet
            className={'place__country' + (value.country ? '' : ' is-empty')}
            value={value.country}
            onChange={(country) => onChange({ ...value, country })}
            label={t('Country', 'देश', '国家/地区')}
            options={options}
            search={t('Search your country', 'अपना देश खोजें', '搜索国家/地区')}
            none={t('No country found', 'कोई देश नहीं मिला', '没有找到')}
            empty={t('Choose', 'चुनें', '请选择')}
          />
        </div>
        <label className="field">
          <span>{t('State or region', 'राज्य या क्षेत्र', '省/州')}</span>
          <input value={value.region} onChange={(e) => onChange({ ...value, region: e.target.value })} required minLength={2} maxLength={60} autoComplete="address-level1" />
        </label>
        <label className="field">
          <span>{t('City', 'शहर', '城市')}</span>
          <input value={value.city} onChange={(e) => onChange({ ...value, city: e.target.value })} required minLength={2} maxLength={60} autoComplete="address-level2" />
        </label>
      </div>
      <small>{t('Buyers see only the country. The state and city are for the admin.', 'खरीदारों को सिर्फ़ देश दिखेगा। राज्य और शहर सिर्फ़ एडमिन देखेंगे।', '买家只能看到国家/地区，省/州和城市仅管理员可见。')}</small>
    </fieldset>
  )
}
