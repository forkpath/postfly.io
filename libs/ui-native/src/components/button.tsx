import type { VariantProps } from 'class-variance-authority'

import * as React from 'react'

import { cva } from 'class-variance-authority'
import { Pressable } from 'react-native'

import { cn } from '@libs/ui-core'

import { TextClassContext } from './text'

const buttonVariants = cva('group shrink-0 flex-row items-center justify-center gap-2 rounded-full shadow-none', {
  variants: {
    variant: {
      default: 'bg-primary active:bg-primary/90 shadow-md shadow-primary/30',
      destructive: 'bg-destructive active:bg-destructive/90 dark:bg-destructive/60',
      outline: 'border-glass-border bg-glass-thin active:bg-accent border',
      secondary: 'bg-secondary active:bg-secondary/80',
      ghost: 'active:bg-accent dark:active:bg-accent/50',
      link: ''
    },
    size: {
      default: 'h-10 px-5 py-2',
      sm: 'h-8 gap-1.5 px-3.5',
      lg: 'h-12 px-6',
      icon: 'h-10 w-10'
    }
  },
  defaultVariants: {
    variant: 'default',
    size: 'default'
  }
})

const buttonTextVariants = cva('text-foreground font-sans-semibold text-sm', {
  variants: {
    variant: {
      default: 'text-primary-foreground',
      destructive: 'text-destructive-foreground',
      outline: 'group-active:text-accent-foreground',
      secondary: 'text-secondary-foreground group-active:text-secondary-foreground',
      ghost: 'group-active:text-accent-foreground',
      link: 'text-primary group-active:underline'
    },
    size: {
      default: '',
      sm: '',
      lg: '',
      icon: ''
    }
  },
  defaultVariants: {
    variant: 'default',
    size: 'default'
  }
})

function Button({
  className,
  variant,
  size,
  ...props
}: React.ComponentProps<typeof Pressable> &
  React.RefAttributes<typeof Pressable> &
  VariantProps<typeof buttonVariants>) {
  return (
    <TextClassContext.Provider value={buttonTextVariants({ variant, size })}>
      <Pressable
        className={cn(props.disabled && 'opacity-50', buttonVariants({ variant, size }), className)}
        role="button"
        {...props}
      />
    </TextClassContext.Provider>
  )
}

export { Button, buttonTextVariants, buttonVariants }
