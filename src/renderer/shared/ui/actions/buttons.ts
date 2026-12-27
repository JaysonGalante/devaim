// The variants and sizes of BaseButton, for a screen that picks one from its state.
export type ButtonVariant = 'default' | 'primary' | 'quiet' | 'danger-quiet';

export type ButtonSize = 'small' | 'regular';

// The variants of BaseIconButton: a primary one stands out over what it covers, a danger one deletes.
export type IconButtonVariant = 'default' | 'primary' | 'danger';

// What a screen asks of BaseButton or BaseIconButton through its template ref: to give it the focus, such as the Cancel of a
// download that the user asked to start again. preventScroll leaves the page where it is when the button is out of view.
export interface ButtonHandle {
  focus(options?: { preventScroll?: boolean }): void;
}
