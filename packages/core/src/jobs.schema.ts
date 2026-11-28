import { z } from 'zod';

/** 추천에 쓰는 내 정보. 서버에는 이것만 보낸다 */
export const JobInterest = z.object({
  roles: z.array(z.string().max(40)).max(6),
  skills: z.array(z.string().max(30)).max(16),
  careerStage: z.enum(['student', 'new-grad', 'junior', 'mid', 'senior', '']),
  location: z.string().max(20).default(''),
});
export type JobInterest = z.infer<typeof JobInterest>;
