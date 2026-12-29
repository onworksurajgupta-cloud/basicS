import { useState } from 'react'

interface UserAvatarProps {
  name: string
  avatar: string
  avatarUrl?: string
  size?: 'xs' | 'sm' | 'md' | 'lg'
  className?: string
}

const SIZE_CLASSES = {
  xs: 'w-7 h-7 text-xs rounded-lg',
  sm: 'w-8 h-8 text-xs rounded-lg',
  md: 'w-11 h-11 text-sm rounded-xl',
  lg: 'w-16 h-16 text-xl rounded-2xl',
} as const

export function UserAvatar({
  name,
  avatar,
  avatarUrl,
  size = 'sm',
  className = '',
}: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false)
  const sizeClass = SIZE_CLASSES[size]

  if (avatarUrl && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={`${name} profile`}
        onError={() => setImgFailed(true)}
        className={`${sizeClass} object-cover border border-teal/30 shrink-0 ${className}`}
      />
    )
  }

  return (
    <div
      className={`${sizeClass} bg-teal/15 text-teal border border-teal/30 flex items-center justify-center font-extrabold shrink-0 ${className}`}
    >
      {avatar}
    </div>
  )
}
