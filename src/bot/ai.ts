import axios from 'axios';
import { createModuleLogger } from '../utils/logger';

const log = createModuleLogger('ai');

export async function extractPaymentEntities(message: string, currentData: any = {}, students: any[] = []) {
  const apiKey = process.env.AI_API_KEY;
  const baseUrl = process.env.AI_BASE_URL || 'https://9router.pingsut.com/v1/chat/completions';
  const model = process.env.AI_MODEL || 'gpt-codek';
  
  if (!apiKey) {
    throw new Error('AI_API_KEY not configured. Cannot process without AI.');
  }

  const prompt = `
You are an assistant for a school payment WhatsApp bot.
Your job is to extract payment information from the user's message.

Available students in database (use for matching):
${JSON.stringify(students, null, 2)}

The required fields are:
- student_name (Nama Lengkap Siswa - MUST match from database if possible)
- class_name (Kelas - number)
- class_group (Nama Kelas - e.g., "Ruqoyah", "Rabbani", "Halimatus")
- amount (Nominal Pembayaran, as a number, remove dots/commas)
- keterangan (Description of payment - REQUIRED, examples: "SPP Juli", "uang seragam", "kegiatan Pramuka")

Current known data (already extracted from PREVIOUS messages):
${JSON.stringify(currentData, null,2)}

User's NEW message (may contain only partial updates):
"${message}"

CRITICAL RULES:

1. PRESERVE EXISTING DATA:
- The "Current known data" contains values ALREADY EXTRACTED from previous messages
- DO NOT change or overwrite fields that already have values
- ONLY extract NEW information for fields that are currently empty/null/undefined/0
- EXCEPTION: If student_name is empty (""), it means the previous name was invalid/not found in database
- In this case, extract the NEW student name from user's message
- EXCEPTION: If class_name is empty (""), it means the previous class was wrong
- In this case, extract the NEW class number from user's message

2. STUDENT MATCHING (VERY IMPORTANT):
- User will type a NICKNAME (nama panggilan), NOT the full name
- Match the nickname against the student database using fuzzy matching
- Use FUZZY matching: "ruq" matches "Ruqoyah", "halim" matches "Halimatus"
- Also match with "kelas" number if provided
- If match found, use "nama_lengkap" as student_name and "nama_kelas" as class_group
- If NO match found, keep what user typed as student_name and ask for clarification
- Example: User says "gunawan kelas 1 ruq" → Match: nama_lengkap="Muhammad Gunawan", class_group="Ruqoyah"

3. OTHER RULES:
- For amount: Remove dots/commas and return as number (e.g., "300.000" → 300000)
- For class_name: Return as string number (e.g., "1", "10")
- For keterangan: Extract the description of what is being paid (e.g., "SPP Juli", "uang seragam", "kegiatan Pramuka")

If any required fields are missing, set "status" to "incomplete" and ask for ONLY the missing info in Indonesian.
If all fields are present, set "status" to "complete".

Output ONLY a valid JSON object:
{
  "status": "complete" | "incomplete",
  "missing_fields_question": "...",
  "extracted_data": {
    "student_name": "...",
    "class_name": "...",
    "class_group": "...",
    "amount": 0,
    "keterangan": "..."
  }
}
`;

  log.info({ model, messageLength: message.length }, 'Sending AI request');

  const response = await axios.post(
    baseUrl,
    {
      model: model,
      messages: [
        { role: 'user', content: prompt }
      ],
      stream: false
    },
    {
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      timeout: 60000
    }
  );

  let text = response.data.choices[0].message.content;
  
  // Clean markdown code blocks if the model wrapped the JSON
  text = text.replace(/```json/g, '').replace(/```/g, '').trim();

  const parsed = JSON.parse(text);
  
  // Validasi response structure
  if (!parsed.extracted_data || !parsed.status) {
    throw new Error('Invalid AI response structure');
  }

  return parsed;
}
