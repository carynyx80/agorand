"use client";
import { useParams } from "next/navigation";
import { Profile } from "@/components/profile";
import { Title } from "@/components/ui";
import { short } from "@/lib/format";
export default function P() { const { address } = useParams<{ address: string }>(); return <><Title>{short(address)}</Title><Profile address={address} /></>; }
