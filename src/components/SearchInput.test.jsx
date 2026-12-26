import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SearchInput from './SearchInput.jsx'

afterEach(cleanup)

function Search({ limit, onQuery, onKeyDown }) {
  const [value, setValue] = useState('')
  return <SearchInput limit={limit} value={value} onKeyDown={onKeyDown} onQuery={text => { setValue(text); onQuery(text) }} />
}

it.each([100, 180, 200, 400])('keeps exactly %i Unicode characters when typing or pasting', async limit => {
  const user = userEvent.setup()
  const onQuery = vi.fn()
  render(<Search limit={limit} onQuery={onQuery} />)
  const input = screen.getByRole('textbox')
  const name = '𠀀'.repeat(limit)
  await user.click(input)
  await user.paste(name)
  expect(input).toHaveValue(name)
  await user.clear(input)
  const prefix = 'a'.repeat(limit - 1)
  await user.paste(prefix + '🏋extra')
  expect(input).toHaveValue(prefix + '🏋')
  await user.clear(input)
  const near = '𠀀'.repeat(limit - 1)
  await user.paste(near)
  await user.keyboard('2x')
  expect(input).toHaveValue(near + '2')
  for (const [text] of onQuery.mock.calls) expect(Array.from(text).length).toBeLessThanOrEqual(limit)
})

it('keeps the suffix, focus and caret when replacing part of a full query', async () => {
  const user = userEvent.setup()
  render(<Search limit={6} onQuery={vi.fn()} />)
  const input = screen.getByRole('textbox')
  await user.click(input)
  await user.paste('12ab李🏋')
  input.setSelectionRange(2, 4)
  await user.paste('𠀀訓extra')
  await user.keyboard('x')
  expect(input).toHaveValue('12𠀀訓李🏋')
  expect(input.selectionStart).toBe('12𠀀訓'.length)
  expect(input).toHaveFocus()
})

it('waits for IME composition to finish before bounding the query or accepting a suggestion', () => {
  const onQuery = vi.fn()
  const onKeyDown = vi.fn()
  render(<Search limit={3} onQuery={onQuery} onKeyDown={onKeyDown} />)
  const input = screen.getByRole('textbox')
  fireEvent.compositionStart(input)
  fireEvent.input(input, { target: { value: '𠀀李lin' }, isComposing: true })
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  expect(input).toHaveValue('𠀀李lin')
  expect(onKeyDown).not.toHaveBeenCalled()
  expect(onQuery).not.toHaveBeenCalled()
  fireEvent.input(input, { target: { value: '𠀀李林趙' }, isComposing: true })
  fireEvent.compositionEnd(input, { data: '林趙' })
  expect(input).toHaveValue('𠀀李林')
  expect(onQuery).toHaveBeenCalledExactlyOnceWith('𠀀李林')
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(onKeyDown).toHaveBeenCalledOnce()
})
