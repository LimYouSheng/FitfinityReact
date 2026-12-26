import { expect, it } from 'vitest'
import { validContactEmail, validPhoneNumber } from '../app/contact.js'
import { searchKey, searchText, validBirthday, validText } from './validation.js'

it('checks Unicode length, visible required text and controls without altering pasted text', () => {
  expect(validText('李🏋', 2, { required: true })).toBe(true)
  expect(validText('李🏋a', 2)).toBe(false)
  expect(validText('', 2)).toBe(true)
  for (const value of [null, {}, ' \u200b', '\u0000', '\ud800', 'a\nb', 'a\tb']) {
    expect(validText(value, 3, { required: true })).toBe(false)
  }
  expect(validText('a\r\nb\tc', 6, { multiline: true })).toBe(true)
  expect(validText('a\u0000', 2, { multiline: true })).toBe(false)
})

it('keeps the contact email limit and rejects controls, malformed addresses and empty inputs', () => {
  const exact = 'a'.repeat(314) + '@b.com'
  expect(validContactEmail(exact)).toBe(true)
  expect(validContactEmail('İ' + exact.slice(1))).toBe(false)
  expect(validContactEmail(' Alice+One@Example.test ')).toBe(true)
  for (const value of [null, '', ' ', 'x' + exact, 'a@@b.com', 'a@b', 'a@b.com\n', 'a b@c.test']) {
    expect(validContactEmail(value)).toBe(false)
  }
})

it('checks phone formatting and both the stored and international limits', () => {
  const valid = (number, countryCode = '+65') => validPhoneNumber({ countryCode, number })
  expect(valid('(123) 456-7890')).toBe(true)
  expect(valid('123456')).toBe(true)
  expect(valid('1'.repeat(13))).toBe(true)
  expect(valid('1'.repeat(14))).toBe(false)
  expect(valid('123456', '')).toBe(false)
  expect(valid('123456', '+0')).toBe(false)
  for (const value of [undefined, '12345', '123\t456', '12a3456', '123456' + '-'.repeat(27)]) {
    expect(valid(value)).toBe(false)
  }
})

it('checks exact birthdays against the business date without rolling invalid days forward', () => {
  const today = '2024-02-29'
  expect(validBirthday(today, today)).toBe(true)
  expect(validBirthday('0001-01-01', today)).toBe(true)
  for (const value of [null, '0000-01-01', '2024-02-30', '2023-02-29', '2024-03-01', '2024-2-1', '2024-01-01T00:00Z']) {
    expect(validBirthday(value, today)).toBe(false)
  }
})

it('preserves words and Unicode when controls separate pasted search terms', () => {
  expect(searchText('李\tMei\r\nChén\u0000😀')).toBe('李 Mei Chén 😀')
  expect(searchText("O’Neil & Sons")).toBe("O’Neil & Sons")
})

it('matches search terms on ordinary spaces and tabs without removing punctuation or accents', () => {
  expect(searchKey('  Li \t   Chén  ')).toBe('li chén')
  expect(searchKey('  10%_Off  ')).toBe('10%_off')
  expect(searchKey('  \t  ')).toBe('')
  expect(searchKey('Li\u00a0Chén')).not.toBe(searchKey('Li Chén'))
})
