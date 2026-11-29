// 시험용(검증 뒤 이 브랜치·PR은 닫음): 일부러 흔들리는 시험. 20번 반복하면 거의 확실히 한 번은 실패한다.
import {test, expect} from '@playwright/test';

test('probe: 일부러 흔들리는 시험', async () => {
  expect(Math.random()).toBeLessThan(0.8);
});
