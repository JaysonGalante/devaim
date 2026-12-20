// The variants and sizes of BaseButton, for a screen that picks one from its state.
export type ButtonVariant = 'default' | 'primary' | 'quiet' | 'danger-quiet';

export type ButtonSize = 'small' | 'regular';

// What a screen asks of BaseButton through its template ref: to give the focus to the button, such as the Cancel of a
// download that the user asked to start again.
export interface ButtonHandle {
  focus(): void;
}
