// Deadlines include the queue, execution and transfer to the guest.
export const TEAM_JOB_MS = 18 * 60 * 1000
export const PART_BYTES = 384 * 1024

// A team brief is project data, not a selector for a recipe or a CLI operation.
// Keep the same UTF-16 budget as the editor. Preserve punctuation and line breaks.
export const MAX_DESK_PROMPT = 4000
export function validDeskPrompt(value) {
  return (
    typeof value === 'string' &&
    value.length <= MAX_DESK_PROMPT &&
    value.trim().length > 0 &&
    value.isWellFormed() &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)
  )
}
