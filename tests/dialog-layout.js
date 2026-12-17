/** WebKit can report fractional heights while a modal slides in. Shared controls
 * also appear inline, and reduced motion has no entrance animation to await. */
export async function waitForDialogLayout(target) {
  await target.evaluate(async element => {
    const dialog = element.closest('.modal-card')
    if (!dialog) return
    // Only the card moves. Descendants can have indefinitely running loaders.
    await Promise.all(dialog.getAnimations()
      .filter(animation => animation.animationName === 'dialog-arrive')
      .map(animation => animation.finished))
  })
}
