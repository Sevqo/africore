import {
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Box,
  Briefcase,
  Building2,
  Calendar,
  CreditCard,
  Factory,
  FileText,
  FolderKanban,
  Globe,
  Layers,
  LifeBuoy,
  Megaphone,
  Package,
  Plug,
  Receipt,
  Repeat,
  Settings,
  Shield,
  ShoppingBag,
  Store,
  Truck,
  Users,
  Wallet,
  Wrench,
  Zap,
} from 'lucide-react';

export function AppIcon({ name, size = 18 }: { name?: string; size?: number }) {
  switch (name) {
    case 'pos':
    case 'payment':
      return <CreditCard size={size} />;
    case 'commerce':
    case 'bag':
      return <Store size={size} />;
    case 'sales':
    case 'orders':
      return <ShoppingBag size={size} />;
    case 'finance':
    case 'invoicing':
      return <Receipt size={size} />;
    case 'accounting':
      return <Wallet size={size} />;
    case 'inventory':
    case 'box':
      return <Package size={size} />;
    case 'crm':
    case 'users':
      return <Users size={size} />;
    case 'people':
      return <Briefcase size={size} />;
    case 'work':
    case 'grid':
      return <FolderKanban size={size} />;
    case 'documents':
    case 'document':
      return <FileText size={size} />;
    case 'calendar':
      return <Calendar size={size} />;
    case 'website':
    case 'globe':
      return <Globe size={size} />;
    case 'analytics':
    case 'chart':
      return <BarChart3 size={size} />;
    case 'automations':
    case 'bolt':
      return <Zap size={size} />;
    case 'business_id':
    case 'shield':
      return <Shield size={size} />;
    case 'procurement':
      return <Box size={size} />;
    case 'marketing':
    case 'megaphone':
      return <Megaphone size={size} />;
    case 'support':
    case 'lifebuoy':
      return <LifeBuoy size={size} />;
    case 'subscriptions':
    case 'repeat':
      return <Repeat size={size} />;
    case 'manufacturing':
    case 'factory':
      return <Factory size={size} />;
    case 'field_operations':
    case 'wrench':
      return <Wrench size={size} />;
    case 'logistics':
    case 'truck':
      return <Truck size={size} />;
    case 'property_hospitality':
    case 'building':
      return <Building2 size={size} />;
    case 'knowledge_learning':
    case 'book':
      return <BookOpen size={size} />;
    case 'studio':
    case 'layers':
      return <Layers size={size} />;
    case 'integrations_hub':
    case 'plug':
      return <Plug size={size} />;
    case 'agent':
      return <Bot size={size} />;
    case 'notifications':
      return <Bell size={size} />;
    case 'settings':
      return <Settings size={size} />;
    default:
      return <Layers size={size} />;
  }
}
