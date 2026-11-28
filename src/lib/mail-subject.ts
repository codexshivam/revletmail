export const MAIL_SUBJECT_MAX_LENGTH = 500;

export function getMailSubjectError(subject: string): string | undefined {
  // Subjects are single-line mail headers. Leave ordinary Unicode text intact.
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(subject)) {
    return 'Use a single line for the subject.';
  }
  if (subject.length > MAIL_SUBJECT_MAX_LENGTH) {
    return `Use ${MAIL_SUBJECT_MAX_LENGTH} characters or fewer for the subject.`;
  }
}
