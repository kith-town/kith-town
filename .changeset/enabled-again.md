---
'@kithtown/ui': patch
---

A form control (`st-button`, `st-field`, `st-select`, `st-checkbox`, `st-switch`, `st-segmented`, `st-radio-group`) that was disabled and is enabled again takes presses again. It stayed drawn disabled, so a form's Save button that waits for a change could be used only with Enter.
