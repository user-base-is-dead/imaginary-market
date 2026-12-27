import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { localDigits, MAIN, myCountry, phoneCountries, phoneCountry, splitPhone } from '../lib/phone'
import { useLocale } from '../state/locale'
import Select from './Select'
import './PhoneField.css'

/** A phone number with its country code: the visitor's own country is picked at first, and any other can be. `initial`: a full number, with "+". */
export default function PhoneField({ label, name, initial = '' }: { label: string; name: string; initial?: string }) {
  const { t, language } = useLocale()
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [first] = useState(() => splitPhone(initial, ''))
  const [picked, setPicked] = useState(first?.country ?? '')
  const [found, setFound] = useState('')
  const [number, setNumber] = useState(first?.rest ?? '')
  const country = phoneCountry(picked || found)
  useEffect(() => {
    let on = true
    void myCountry().then((c) => on && setFound(c))
    return () => {
      on = false
    }
  }, [])

  const options = useMemo(() => {
    const names = new Intl.DisplayNames([language], { type: 'region' })
    const english = new Intl.DisplayNames(['en'], { type: 'region' })
    return phoneCountries
      .map((c) => ({ value: c.id, label: names.of(c.id) ?? c.id, short: `${c.id} +${c.code}`, hint: '+' + c.code, find: `${english.of(c.id)} ${c.id}`, first: MAIN[c.code] === c.id }))
      .sort((a, b) => a.label.localeCompare(b.label, language))
  }, [language])

  const digits = country ? localDigits(number, country) : ''
  const problem = !country
    ? t('Pick your country code', 'अपना देश कोड चुनें', '请选择国家代码')
    : digits.length < country.min || digits.length > country.max
      ? country.min === country.max
        ? t(`This number needs ${country.max} digits`, `इस नंबर में ${country.max} अंक होने चाहिए`, `号码应为 ${country.max} 位数字`)
        : t(`This number needs ${country.min} to ${country.max} digits`, `इस नंबर में ${country.min} से ${country.max} अंक होने चाहिए`, `号码应为 ${country.min} 至 ${country.max} 位数字`)
      : ''
  // The browser's own message shows at the field when the form is sent.
  useEffect(() => input.current?.setCustomValidity(number ? problem : ''), [number, problem])

  return (
    <div className="phone">
      <label htmlFor={id}>{label}</label>
      <div className="phone__row">
        <Select
          className={'phone__code' + (country ? '' : ' is-empty')}
          value={country?.id ?? ''}
          options={options}
          onChange={(v) => {
            setPicked(v)
            input.current?.focus()
          }}
          label={t('Country code', 'देश कोड', '国家代码')}
          search={t('Search country or code', 'देश या कोड खोजें', '搜索国家或代码')}
          none={t('No country found', 'कोई देश नहीं मिला', '找不到国家')}
          empty={t('Code', 'कोड', '代码')}
          minWidth={280}
          sheet
        />
        <input
          ref={input}
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          required
          maxLength={32}
          value={number}
          placeholder={t('Phone number', 'फ़ोन नंबर', '电话号码')}
          onChange={(e) => {
            const text = e.target.value.replace(/[^\d+ ()-]/g, '')
            // A full number, pasted or filled in by the browser, brings its own country along.
            const full = splitPhone(text, country?.id ?? '')
            if (full && full.rest) {
              setPicked(full.country)
              setNumber(full.rest)
            } else setNumber(text)
          }}
        />
      </div>
      <input type="hidden" name={name} value={country && digits ? `+${country.code}${digits}` : ''} />
    </div>
  )
}
