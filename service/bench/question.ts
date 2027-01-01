/** The question the desktop version was measured with. There the form of the answer is fixed by a schema. Here it is asked for in words. */
export const CONTRACT_QUESTION = 'List every clause that lets a party terminate or cancel the agreement with LESS THAN 30 days notice. Give the clause number and the notice period in days. Leave out clauses with 30 days or more, and periods that are not termination notice, such as payment or inspection. Write one line for each, in this form: Clause 7: 14 days';
/** Reads such lines back. */
export const readAnswer = (answer: string): string[] => [...answer.matchAll(/clause\s*\**(\d+)\**[^\n]*?(\d+)\)?\s*(?:\w+\s)?day/gi)].map(m => `${m[1]}:${m[2]}`);
