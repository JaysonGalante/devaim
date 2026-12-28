// The template ref of MessageForm, and of the view of a conversation: to write to the agent, and to know whether the user does.
export interface MessageFormHandle {
  focus(): void;
  hasFocus(): boolean;
}
