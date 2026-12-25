/** The key goes into a field, so it is not a shortcut. */
export const typing = (target: EventTarget | null) => {
  const element = target as HTMLElement | null
  return element?.tagName === 'SELECT' || element?.tagName === 'TEXTAREA' || element?.tagName === 'INPUT' && !['range', 'checkbox', 'button'].includes((element as HTMLInputElement).type)
}
