import { describe, it, expect } from 'vitest';
import { photoFileNames } from './photo-names';

describe('照片檔名', () => {
  it('棟名_房號_月份，重複加序號', () => {
    expect(photoFileNames([
      { folder: '電表照片', building: '仁和路', room_no: '3A', period: '2027-01', path: 'u/2027-01/1.jpg' },
      { folder: '匯款證明', building: '仁和路', room_no: '3A', period: '2027-01', path: 'u/2027-01/2.png' },
      { folder: '匯款證明', building: '仁和路', room_no: '3A', period: '2027-01', path: 'u/2027-01/3.png' },
    ])).toEqual(['電表照片/仁和路_3A_116年1月.jpg', '匯款證明/仁和路_3A_116年1月.png', '匯款證明/仁和路_3A_116年1月_2.png']);
  });
});
