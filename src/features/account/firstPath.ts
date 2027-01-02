import type { Me, Role } from './types'

/** 역할마다 처음 보일 화면 (D-096) */
// shortcut: 운영 관리자의 화면은 M2에 정한다. 그때 routes.tsx의 역할과 함께 고친다
export const firstPath: Record<Role, string> = { LEARNER: '/', CONTENT_ADMIN: '/admin/questions', OPS_ADMIN: '/' }

/** 목표를 정하지 않은 학습자는 목표 설정부터 한다 (D-096) */
export const homeOf = (me: Me) => (me.role === 'LEARNER' && me.goal === null ? '/goal' : firstPath[me.role])
