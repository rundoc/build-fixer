#!/bin/bash

# Build Fixer Script for Platform Repository
# This script automates fixing build issues in the platform repo

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${GREEN}🔧 Platform Build Fixer${NC}"
echo "========================================"

# Configuration
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
BUILD_FIXER_DIR="$(dirname "$SCRIPT_DIR")"
PLATFORM_REPO="https://github.com/rundoc/platform"
PLATFORM_DIR="../platform"

# Default values
BRANCH="main"
BUILD_LOGS=""
MONITOR=true
VERBOSE=false

# Parse arguments
while [[ $# -gt 0 ]]; do
  case $1 in
    -b|--branch)
      BRANCH="$2"
      shift 2
      ;;
    -l|--logs)
      BUILD_LOGS="$2"
      shift 2
      ;;
    --no-monitor)
      MONITOR=false
      shift
      ;;
    -v|--verbose)
      VERBOSE=true
      shift
      ;;
    -h|--help)
      echo "Usage: $0 [OPTIONS]"
      echo ""
      echo "Options:"
      echo "  -b, --branch BRANCH    Branch to fix (default: main)"
      echo "  -l, --logs FILE        Path to build failure logs"
      echo "  --no-monitor           Don't monitor progress after starting"
      echo "  -v, --verbose          Enable verbose output"
      echo "  -h, --help             Show this help message"
      exit 0
      ;;
    *)
      echo -e "${RED}Unknown option: $1${NC}"
      exit 1
      ;;
  esac
done

# Check if we're in the build-fixer directory
if [ ! -f "$BUILD_FIXER_DIR/package.json" ]; then
  echo -e "${RED}Error: Not in build-fixer directory${NC}"
  echo "Please run this script from the build-fixer/platform-setup directory"
  exit 1
fi

# Check for required environment files
echo -e "${YELLOW}Checking environment files...${NC}"

API_KEYS_FILE="$HOME/.build-fixer/api-keys.env"
PLATFORM_SETTINGS="$SCRIPT_DIR/platform-settings.env.template"

if [ ! -f "$API_KEYS_FILE" ]; then
  echo -e "${YELLOW}API keys file not found at $API_KEYS_FILE${NC}"
  echo "Creating from template..."
  mkdir -p "$HOME/.build-fixer"
  cp "$SCRIPT_DIR/api-keys.env.template" "$API_KEYS_FILE"
  echo -e "${RED}Please edit $API_KEYS_FILE with your API keys${NC}"
  exit 1
fi

if [ ! -f "$PLATFORM_SETTINGS" ]; then
  echo -e "${RED}Platform settings not found at $PLATFORM_SETTINGS${NC}"
  exit 1
fi

# If no build logs provided, try to capture current build failure
if [ -z "$BUILD_LOGS" ]; then
  echo -e "${YELLOW}No build logs provided. Attempting to capture build failure...${NC}"
  
  # Create temporary log file
  BUILD_LOGS="/tmp/platform-build-$(date +%Y%m%d-%H%M%S).log"
  
  # Try to build the platform repo and capture errors
  if [ -d "$PLATFORM_DIR" ]; then
    echo "Running build in $PLATFORM_DIR..."
    cd "$PLATFORM_DIR"
    pnpm run build 2>&1 | tee "$BUILD_LOGS"
    BUILD_EXIT_CODE=${PIPESTATUS[0]}
    cd - > /dev/null
    
    if [ $BUILD_EXIT_CODE -eq 0 ]; then
      echo -e "${GREEN}Build succeeded! No fixes needed.${NC}"
      rm "$BUILD_LOGS"
      exit 0
    else
      echo -e "${YELLOW}Build failed. Logs captured in $BUILD_LOGS${NC}"
    fi
  else
    echo -e "${RED}Platform directory not found at $PLATFORM_DIR${NC}"
    echo "Please provide build logs with -l option"
    exit 1
  fi
fi

# Build the command
echo -e "${GREEN}Starting build fixer...${NC}"
cd "$BUILD_FIXER_DIR"

CMD="npm run fix --"
CMD="$CMD -e $API_KEYS_FILE"
CMD="$CMD -e $PLATFORM_SETTINGS"
CMD="$CMD -r $PLATFORM_REPO"
CMD="$CMD -b $BRANCH"

if [ -n "$BUILD_LOGS" ]; then
  CMD="$CMD -l $BUILD_LOGS"
fi

if [ "$MONITOR" = true ]; then
  CMD="$CMD -m"
else
  CMD="$CMD --no-monitor"
fi

if [ "$VERBOSE" = true ]; then
  CMD="$CMD -v"
fi

echo "Executing: $CMD"
echo "========================================"

# Execute the build fixer
eval $CMD