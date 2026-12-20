import type { ProjectType } from '#shared/contract';

// What the view of Settings → Skills asks of its section once a change ends, to put the focus where the old section
// put it.
export interface SkillsSectionHandle {
  // Gives the focus to the switch of a built-in skill.
  focusSwitch(skillId: string): void;
  // Once the removal of the skill at that index of a project type ends, gives the focus to the row that takes its place,
  // else to the last row, else to "Add a skill". It moves nothing while the skill is still listed: its Remove keeps it.
  focusAfterRemoval(projectType: ProjectType, index: number, skillId: string): void;
  // Empties the form that adds a skill to a project type, and gives the focus to its Name.
  clearForm(projectType: ProjectType): void;
}

export interface CoreSkillFormHandle {
  // Empties the name, the repository, the branch and the folder, keeps the source and the usage, and gives the focus
  // to the Name, as once a skill is added.
  clear(): void;
  // Gives the focus to "Add a skill", once the last row of its list is removed.
  focusSummary(): void;
}
